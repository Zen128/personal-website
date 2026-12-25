// Theme toggle. The stored choice is applied by a small inline script in each page's <head>, before first paint.
const root = document.documentElement;
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

function currentTheme() {
  return root.dataset.theme || (systemDark.matches ? 'dark' : 'light');
}

for (const button of document.querySelectorAll('.theme-toggle')) {
  button.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try { localStorage.setItem('theme', next); } catch (error) { /* private mode: the choice lasts for this page only */ }
    document.dispatchEvent(new CustomEvent('themechange'));
  });
}
systemDark.addEventListener('change', () => document.dispatchEvent(new CustomEvent('themechange')));

// Copy buttons: <button data-copy="#id"> copies the text of that element.
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const source = document.querySelector(button.dataset.copy);
    if (!source) return;
    const label = button.textContent;
    try {
      await navigator.clipboard.writeText(source.textContent);
      button.textContent = 'Copied';
    } catch (error) {
      button.textContent = 'Select the text to copy';
    }
    setTimeout(() => { button.textContent = label; }, 1600);
  });
}
