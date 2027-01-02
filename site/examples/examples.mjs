const $ = id => document.getElementById(id)
const cards = [...document.querySelectorAll('#all a')]
/** Where a copied page finds the library. */
const HOME = 'https://chungjung.is-an.ai/blood-map/blood-map.mjs'

const escape = s => s.replace(/[&<]/g, c => (c === '&' ? '&amp;' : '&lt;'))
const paint = code => escape(code).replace(/(^|\s)(\/\/ .*|\/\*\*.*\*\/)$/gm, '$1<u>$2</u>').replace(/'[^'\n]*'/g, '<em>$&</em>')

async function show(card) {
  for (const c of cards) c.toggleAttribute('aria-current', c === card)
  $('open').hidden = false
  $('name').textContent = card.querySelector('b').textContent
  $('about').innerHTML = card.querySelector('span').innerHTML
  $('alone').href = card.href
  $('take').textContent = 'Copy the page'
  $('stage').title = $('name').textContent
  // Not in the history, so that going back leaves this page.
  $('stage').contentWindow.location.replace(card.href)
  const code = (await (await fetch(card.href)).text()).replace("'../blood-map.mjs'", `'${HOME}'`)
  if (!card.hasAttribute('aria-current')) return
  $('code').innerHTML = paint(code)
  $('code').dataset.code = code
  $('code').parentElement.scrollTop = 0
}

for (const card of cards)
  card.onclick = e => {
    // In a new tab it opens by itself.
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    e.preventDefault()
    location.hash = card.id
  }

const pick = () => cards.find(c => c.id === location.hash.slice(1))
onhashchange = () => {
  const card = pick()
  if (!card) return
  show(card)
  $('open').scrollIntoView()
}
show(pick() ?? $('quakes'))
if (pick()) $('open').scrollIntoView()

$('take').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('code').dataset.code)
    $('take').textContent = 'Copied'
  } catch {
    getSelection().selectAllChildren($('code'))
    $('take').textContent = 'Press ⌘C or Ctrl+C'
  }
}
