(() => {
  const paper = document.querySelectorAll('input[name="paper"]');
  const modes = document.querySelectorAll('input[name="mode"]');
  const stations = document.querySelectorAll('.track-board input');
  const languageLink = document.querySelector('.language');
  const otherLanguage = new URL(languageLink.href);
  const isChinese = document.documentElement.lang === 'zh-CN';
  const recordings = document.querySelectorAll('#watch details');
  const prompt = document.getElementById('prompt');
  const status = document.getElementById('copy-status');
  const copyButton = document.getElementById('copy-prompt');

  function selectedPaper() {
    return document.getElementById('paper-r').checked ? 'resnet' : 'transformer';
  }

  function storeChoices(url) {
    const paper = selectedPaper();
    const key = paper === 'resnet' ? 'r' : 't';
    const stop = document.querySelector('input[name="station-' + key + '"]:checked').id.slice(-1);
    if (paper === 'resnet') url.searchParams.set('paper', paper);
    else url.searchParams.delete('paper');
    if (document.getElementById('discussion').checked) url.searchParams.set('mode', 'discussion');
    else url.searchParams.delete('mode');
    if (stop !== 'c') url.searchParams.set('stop', stop);
    else url.searchParams.delete('stop');
  }

  function updateLinks() {
    const next = new URL(otherLanguage);
    const here = new URL(location.href);
    next.search = here.search;
    next.searchParams.delete('lang');
    storeChoices(next);
    next.hash = here.hash;
    if (location.protocol !== 'file:') next.pathname = next.pathname.replace(/index\.html$/, '');
    languageLink.href = next.href;
    const current = selectedPaper();
    for (const details of recordings) {
      if (details.dataset.paper !== current) details.querySelector('video').pause();
      else if (here.hash === '#watch') details.open = true;
    }
    status.textContent = '';
  }

  function restore() {
    const query = new URLSearchParams(location.search);
    const key = query.get('paper') === 'resnet' ? 'r' : 't';
    document.getElementById('paper-' + key).checked = true;
    for (const radio of modes) {
      radio.checked = radio.value === (query.get('mode') === 'discussion' ? 'discussion' : 'solo');
    }
    const stop = query.get('stop');
    document.getElementById('stop-' + key + '-' + (['a', 'b'].includes(stop) ? stop : 'c')).checked = true;
    updateLinks();
  }

  function remember(event) {
    const url = new URL(location.href);
    storeChoices(url);
    try {
      if (event.target.closest('.track-board')) history.replaceState(null, '', url);
      else history.pushState(null, '', url);
    } catch {
      // Local file viewers can restrict history. The form still works there.
      if (location.protocol !== 'file:') location.assign(url.href);
    }
    updateLinks();
  }

  for (const radio of [...paper, ...modes, ...stations]) radio.addEventListener('change', remember);
  window.addEventListener('popstate', restore);
  window.addEventListener('hashchange', updateLinks);
  window.addEventListener('pageshow', restore);
  copyButton.hidden = false;
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt.innerText.trim());
      status.textContent = isChinese ? '提示已复制。' : 'Prompt copied.';
    } catch {
      const selection = window.getSelection();
      const range = document.createRange();
      prompt.focus();
      range.selectNodeContents(prompt);
      selection.removeAllRanges();
      selection.addRange(range);
      status.textContent = isChinese ? '已选中提示文字，可以使用设备的复制功能。' : 'Prompt selected. Use your device’s Copy command.';
    }
  });
  restore();
})();
