const phraseInput = document.getElementById('phrase');
const statusEl = document.getElementById('status');
const startBtn = document.getElementById('start');
const stopBtn = document.getElementById('stop');
const allowedSiteEl = document.getElementById('allowedSite');
const unlockBackgroundEl = document.getElementById('unlockBackground');

init();
startBtn.addEventListener('click', startStudy);
stopBtn.addEventListener('click', stopStudy);

async function init() {
  const response = await chrome.runtime.sendMessage({ type: 'get-state' });
  if (!response?.ok) {
    setStatus(response?.error || 'Could not load state.', true);
    return;
  }

  const { state } = response;
  phraseInput.value = state.unlockPhrase || '';
  unlockBackgroundEl.value = state.unlockBackground || 'dawn';

  if (state.enabled && state.allowedHost) {
    allowedSiteEl.textContent = `Only ${state.allowedHost} is currently allowed.`;
  } else {
    allowedSiteEl.textContent = `The current tab's site will become the only allowed site.`;
  }

  setStatus(state.enabled ? 'Study mode is active.' : 'Study mode is off.');
}

async function startStudy() {
  const unlockPhrase = phraseInput.value.trim();
  if (!unlockPhrase) {
    setStatus('Enter an unlock phrase first.', true);
    return;
  }

  const response = await chrome.runtime.sendMessage({
    type: 'start-study',
    unlockPhrase,
    unlockBackground: unlockBackgroundEl.value
  });

  if (!response?.ok) {
    setStatus(response?.error || 'Could not start study mode.', true);
    return;
  }

  allowedSiteEl.textContent = `Only ${response.allowedHost} is now allowed.`;
  setStatus('Study mode started. Every other website will be blocked.');
}

async function stopStudy() {
  const response = await chrome.runtime.sendMessage({ type: 'stop-study' });
  if (!response?.ok) {
    setStatus(response?.error || 'Could not stop study mode.', true);
    return;
  }

  allowedSiteEl.textContent = `The current tab's site will become the only allowed site.`;
  setStatus('Study mode stopped.');
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}
