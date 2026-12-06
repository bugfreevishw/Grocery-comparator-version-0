let data = null;
let list = [];   // each entry: { name, qty }

const $ = id => document.getElementById(id);
const money = n => '₹' + Math.round(n).toLocaleString('en-IN');
try { list = JSON.parse(localStorage.getItem('groceryList')) || []; } catch (e) {}

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

// Find an item by its name or any other name (alias)
function findItem(text) {
  const t = text.trim().toLowerCase();
  return data && data.items.find(i => i.name.toLowerCase() === t || i.aliases.includes(t));
}

// ---------- Load the JSON file ----------
function start(json) {
  data = json;
  $('loader').hidden = true;
  $('banner').hidden = !data.sample;
  $('banner').textContent = 'SAMPLE DATA: ' + data.note;
  $('names').replaceChildren(...data.items.map(i => new Option(i.name)));
  list = list.filter(entry => findItem(entry.name));
  render();
}

fetch('prices.json')
  .then(response => response.json())
  .then(start)
  .catch(() => $('loader').hidden = false);

$('file').onchange = async e => {
  try { start(JSON.parse(await e.target.files[0].text())); }
  catch (err) { alert('That file is not a valid prices.json'); }
};

// ---------- Calculations ----------
// You can only buy whole packs
const packs = (item, qty) => Math.ceil(qty / item.size - 1e-9);
const hasPrice = (item, app) => item.prices[app] > 0;
const cost = (item, qty, app) => hasPrice(item, app) ? packs(item, qty) * item.prices[app] : Infinity;

// Buy every item from the cheapest app among "apps", then add fees
function plan(apps, orders) {
  const subtotal = {}, choice = [];
  for (const { name, qty } of list) {
    const item = findItem(name);
    let best = apps[0];
    for (const a of apps) if (cost(item, qty, a) < cost(item, qty, best)) best = a;
    if (!hasPrice(item, best)) return null;   // not sold in these apps
    subtotal[best] = (subtotal[best] || 0) + cost(item, qty, best);
    choice.push({ name, app: best });
  }
  let goods = 0, fees = 0;
  for (const a in subtotal) {
    const rule = data.apps[a];
    const free = subtotal[a] / orders >= rule.freeAbove;   // average order value
    goods += subtotal[a];
    fees += orders * ((free ? 0 : rule.deliveryFee) + rule.otherFee);
  }
  return { goods, fees, total: goods + fees, used: Object.keys(subtotal), choice };
}

// All possible groups of apps: [a], [b], [a, b] ...
function groups(keys) {
  return keys.reduce((all, k) => all.concat(all.map(g => [...g, k])), [[]]).slice(1);
}

// ---------- Show on screen ----------
function render() {
  try { localStorage.setItem('groceryList', JSON.stringify(list)); } catch (e) {}
  if (!data) return;

  $('list').replaceChildren(...list.map((entry, index) => {
    const li = make('li', `${entry.name}: ${entry.qty} ${findItem(entry.name).unit} per month`);
    const remove = make('button', 'Remove', 'grey');
    remove.onclick = () => { list.splice(index, 1); render(); };
    li.append(remove);
    return li;
  }));

  const summary = $('summary'), table = $('table');
  summary.replaceChildren();
  table.replaceChildren();
  if (!list.length) { summary.append(make('p', 'Add items to see your expense.')); return; }

  const keys = Object.keys(data.apps);
  const orders = Math.max(1, Math.floor(Number($('orders').value)) || 1);
  const single = keys.map(k => plan([k], orders));
  const lowestTotal = Math.min(...single.filter(Boolean).map(p => p.total));

  const appNames = keys.map(k => data.apps[k].name);
  const addRow = (label, values, lowest, tag = 'td', rowClass = '') => {
    const tr = make('tr', undefined, tag === 'th' ? 'head' : rowClass);
    tr.append(make(tag, label));
    values.forEach((v, i) => {
      const cell = make(tag, v, lowest && lowest[i] ? 'low' : '');
      if (tag === 'td') cell.dataset.label = appNames[i];   // shown on small screens
      tr.append(cell);
    });
    table.append(tr);
  };

  addRow('Item', keys.map(k => data.apps[k].name), null, 'th');
  for (const { name, qty } of list) {
    const item = findItem(name);
    const costs = keys.map(k => cost(item, qty, k));
    const min = Math.min(...costs);
    addRow(`${name} (${packs(item, qty)} × ${item.size} ${item.unit})`,
      costs.map(c => c === Infinity ? 'N/A' : money(c)), costs.map(c => c === min && c !== Infinity));
  }
  addRow('Delivery + other fees', single.map(p => p ? money(p.fees) : 'N/A'), null, 'td', 'fees');
  addRow('MONTHLY TOTAL', single.map(p => p ? money(p.total) : 'N/A'), single.map(p => p && p.total === lowestTotal), 'td', 'total');

  const winners = keys.filter((k, i) => single[i] && single[i].total === lowestTotal).map(k => data.apps[k].name);
  if (winners.length) {
    summary.append(make('p', `Cheapest single app: ${winners.join(' / ')} at ${money(lowestTotal)} per month`, 'best'));
    const highest = Math.max(...single.filter(Boolean).map(p => p.total));
    summary.append(make('p', `Difference from the costliest app: ${money(highest - lowestTotal)} a month, ${money((highest - lowestTotal) * 12)} a year.`));
  } else {
    summary.append(make('p', 'No single app has every item on your list.'));
  }

  const mixes = groups(keys).map(g => plan(g, orders)).filter(Boolean)
    .sort((a, b) => a.total - b.total || a.used.length - b.used.length);
  const mix = mixes[0];
  if (mix && mix.used.length > 1 && !(mix.total >= lowestTotal)) {
    summary.append(make('p', `Splitting your order can cost ${money(mix.total)}:`));
    const ul = make('ul');
    mix.choice.forEach(c => ul.append(make('li', `${c.name} from ${data.apps[c.app].name}`)));
    summary.append(ul);
  }
  if (data.sample) summary.append(make('p', 'These results use sample data.', 'warning'));
}

// ---------- Buttons and inputs ----------
$('item').oninput = () => {
  const item = findItem($('item').value);
  $('unit').textContent = item ? item.unit : '';
};

$('form').onsubmit = e => {
  e.preventDefault();
  const item = findItem($('item').value);
  const qty = Number($('qty').value);
  if (!item) { $('message').textContent = data ? 'That item is not in the price list.' : 'Load prices.json first.'; return; }
  const old = list.find(entry => entry.name === item.name);
  if (old) old.qty = qty; else list.push({ name: item.name, qty });
  $('message').textContent = '';
  $('unit').textContent = '';
  $('form').reset();
  render();
};

$('orders').oninput = render;
$('clear').onclick = () => { list = []; render(); };
