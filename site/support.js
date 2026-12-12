const copy = document.getElementById('copy')
const result = document.getElementById('result')
copy.hidden = false
copy.addEventListener('click', async () => {
  const node = document.getElementById('address')
  try {
    await navigator.clipboard.writeText(node.textContent.trim())
    result.textContent = 'Address copied. Double-check it in your wallet.'
  } catch {
    const selected = window.getSelection()
    const range = document.createRange()
    range.selectNodeContents(node)
    selected?.removeAllRanges()
    selected?.addRange(range)
    result.textContent = 'Select and copy the address above manually.'
  }
})
