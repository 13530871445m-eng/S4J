try {
  var s4jTheme = localStorage.getItem('s4j-theme')
  if (s4jTheme !== 'dark' && s4jTheme !== 'light') {
    s4jTheme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }
  document.documentElement.dataset.theme = s4jTheme
} catch (e) {
  document.documentElement.dataset.theme = 'dark'
}
