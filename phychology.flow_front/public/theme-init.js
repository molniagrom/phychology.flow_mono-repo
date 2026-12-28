// Apply the saved preference before the first paint.
try {
  document.documentElement.dataset.theme = localStorage.getItem('phychology-flow-theme') === 'dark' ? 'dark' : 'light'
} catch {
  document.documentElement.dataset.theme = 'light'
}
