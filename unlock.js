const input = document.getElementById('unlockPhrase');
const button = document.getElementById('unlockBtn');
const statusEl = document.getElementById('unlockStatus');

const BACKGROUND_IMAGES = {
  dawn: 'assets/backgrounds/dawn.svg',
  mountain: 'assets/backgrounds/mountain.svg',
  ocean: 'assets/backgrounds/ocean.svg'
};

init();
button.addEventListener('click', submit);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') submit();
});

async function init() {
  const response = await chrome.runtime.sendMessage({ type: 'get-state' });
  const background = response?.ok ? response.state.unlockBackground : 'dawn';
  applyBackground(background);
}

async function submit() {
  const value = input.value;
  const response = await chrome.runtime.sendMessage({
    type: 'request-unlock',
    value
  });

  if (!response?.ok) {
    setStatus(response?.error || 'Unlock failed.', true);
    input.select();
    return;
  }

  setStatus('Unlocked.');
}

function applyBackground(name) {
  const key = Object.prototype.hasOwnProperty.call(BACKGROUND_IMAGES, name) ? name : 'dawn';
  const imageUrl = chrome.runtime.getURL(BACKGROUND_IMAGES[key]);
  document.body.style.backgroundImage = `linear-gradient(rgba(0, 0, 0, 0.28), rgba(0, 0, 0, 0.28)), url("${imageUrl}")`;
}

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', isError);
}
