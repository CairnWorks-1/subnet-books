const form = document.getElementById('brief')
const request = document.getElementById('request')
const page = document.getElementById('reply')
const result = document.getElementById('result')
const send = document.getElementById('send')
let previous, key
if (
  window.isSecureContext &&
  crypto.randomUUID &&
  location.origin === 'https://subnet-books.cairnworks.here.now'
)
  form.hidden = false
for (const field of [request, page]) field.addEventListener('input', () => field.setCustomValidity(''))
form.addEventListener('submit', async (event) => {
  event.preventDefault()
  if (send.disabled) return
  const description = request.value.trim()
  if (
    description.length < 12 ||
    /0x[a-f0-9]{40}|[\w.+-]+@[\w.-]+\.\w{2,}|https?:\/\/|\b5[1-9A-HJ-NP-Za-km-z]{47}\b/i.test(
      description,
    )
  ) {
    request.setCustomValidity(
      'Write a brief description without account identifiers, addresses or links.',
    )
    request.reportValidity()
    return
  }
  const payload = { description }
  {
    let link
    try {
      link = new URL(page.value.trim())
    } catch {
      /* use the same inline validation */
    }
    if (
      !link ||
      link.protocol !== 'https:' ||
      link.username ||
      link.password ||
      link.search ||
      link.hash ||
      link.href.length > 360
    ) {
      page.setCustomValidity(
        'Use a public HTTPS project page without query parameters or access tokens.',
      )
      page.reportValidity()
      return
    }
    payload.reply_page = link.href
  }
  const body = JSON.stringify(payload)
  if (previous !== body) {
    key = crypto.randomUUID()
    previous = body
  }
  send.disabled = request.disabled = page.disabled = true
  result.setAttribute('role', 'status')
  result.textContent = 'Sending…'
  try {
    const response = await fetch('./.herenow/data/format_requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body,
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(18_000),
    })
    if (!response.ok) throw new Error()
    const { record } = await response.json()
    if (!record?.id || typeof record.id !== 'string') throw new Error()
    form.hidden = true
    request.value = page.value = ''
    result.textContent =
      'Brief received. Save your reference ' + record.id + '. No order or payment has been made.'
    result.focus()
  } catch {
    send.disabled = request.disabled = page.disabled = false
    result.setAttribute('role', 'alert')
    result.textContent =
      'We could not confirm delivery. Retry with the same details or use the studio email below.'
  }
})

const copy = document.getElementById('copy')
const prompts = Array.from(document.querySelectorAll('#template li'), (row) => row.textContent.trim())
const draft =
  [
    'Use invented rows only. Leave out attachments, client and account details, addresses and keys.',
    ...prompts,
  ].join('\n\n') + '\n'
const copied = document.getElementById('copied')
const email = document.getElementById('email')
email.href += '&body=' + encodeURIComponent(draft)
if (window.isSecureContext && navigator.clipboard?.writeText) {
  copy.hidden = false
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(draft)
      copied.textContent = 'Copied. Paste into a new email and fill in the prompts.'
    } catch {
      copied.textContent = 'Select the prompts above and copy them manually.'
    }
  })
}
