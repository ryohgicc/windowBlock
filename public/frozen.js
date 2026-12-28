const params = new URLSearchParams(location.search);
const originalUrl = params.get('url') || '';
const title = params.get('title') || originalUrl;
const pageTitle = document.querySelector('#pageTitle');
const restoreButton = document.querySelector('#restoreButton');

document.title = title ? `${title} - 页面已冻结` : '页面已冻结';
pageTitle.textContent = title;

restoreButton.addEventListener('click', () => {
  if (originalUrl) location.href = originalUrl;
});
