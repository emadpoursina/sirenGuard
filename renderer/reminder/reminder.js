const mediaWrap = document.getElementById('media-wrap');
const captionEl = document.getElementById('caption');
const fallbackEl = document.getElementById('fallback');
const countdownEl = document.getElementById('countdown');
const continueBtn = document.getElementById('continue-btn');

let countdownTimer = null;
let remainingSec = 0;
let mediaKind = 'none';
let minWatchMet = false;
let videoEnded = false;
let completed = false;
let clickRequirement = null;
// Last Continue-button placement; persists across displays so a display's
// first placement also differs from the previous display's last (US3 3.1).
let lastPlacement = null;
// One beep train for the overlay's whole active period (FR-008): started in
// the onShow handler, stopped at the completing click.
const beep = window.ReminderHarden.createBeepController();

function clearCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function placeContinueButton() {
  // Measure after unhiding so the real button size drives the bounds
  // (FR-005); `lastPlacement` is passed as `previous` so a placement always
  // differs from the one it replaced — across clicks and across displays.
  const rect = continueBtn.getBoundingClientRect();
  const placement = window.ReminderHarden.randomButtonPosition({
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    buttonWidth: rect.width,
    buttonHeight: rect.height,
    previous: lastPlacement,
  });
  lastPlacement = placement;
  continueBtn.style.left = `${placement.left}px`;
  continueBtn.style.top = `${placement.top}px`;
}

function updateContinueState() {
  const canContinue =
    mediaKind === 'video' ? minWatchMet || videoEnded : minWatchMet;
  const wasActive = !continueBtn.disabled;
  continueBtn.disabled = !canContinue;
  continueBtn.hidden = !canContinue;
  if (canContinue) {
    countdownEl.textContent = 'You can continue';
    if (!wasActive) {
      // The transition to active: the display's first randomized placement.
      // Redundant calls while already active never re-randomize (FR-004).
      placeContinueButton();
    }
  }
}

function startCountdown(minWatchSec) {
  remainingSec = minWatchSec;
  countdownEl.textContent = `Wait ${remainingSec}s`;
  clearCountdown();
  countdownTimer = setInterval(() => {
    remainingSec -= 1;
    if (remainingSec > 0) {
      countdownEl.textContent = `Wait ${remainingSec}s`;
      return;
    }
    minWatchMet = true;
    clearCountdown();
    updateContinueState();
  }, 1000);
}

function finishOnce() {
  if (completed) {
    return;
  }
  completed = true;
  clearCountdown();
  // The completing click ends the beep at the same instant the overlay
  // closes — nothing sounds during the lock screen or after (SC-005).
  beep.stop();
  window.reminderOverlay.complete();
}

function renderMedia(payload) {
  mediaWrap.innerHTML = '';
  mediaWrap.hidden = true;
  fallbackEl.hidden = true;
  mediaKind = 'none';
  videoEnded = false;

  if (!payload.mediaUrl) {
    fallbackEl.hidden = false;
    return;
  }

  if (payload.mediaType === 'video') {
    mediaKind = 'video';
    const video = document.createElement('video');
    video.src = payload.mediaUrl;
    video.autoplay = true;
    video.playsInline = true;
    video.addEventListener('loadeddata', () => {
      const playPromise = video.play();
      if (playPromise) {
        playPromise.catch(() => {});
      }
    });
    video.addEventListener('ended', () => {
      videoEnded = true;
      updateContinueState();
    });
    video.addEventListener('error', () => {
      fallbackEl.hidden = false;
      videoEnded = true;
      updateContinueState();
    });
    mediaWrap.appendChild(video);
  } else {
    mediaKind = 'image';
    const img = document.createElement('img');
    img.src = payload.mediaUrl;
    img.alt = 'Reminder';
    img.addEventListener('error', () => {
      fallbackEl.hidden = false;
      updateContinueState();
    });
    mediaWrap.appendChild(img);
  }

  mediaWrap.hidden = false;
}

continueBtn.addEventListener('click', () => {
  if (!continueBtn.disabled) {
    if (!clickRequirement || clickRequirement.registerClick()) {
      finishOnce();
    } else {
      // Requirement not met: the overlay stays open and the button jumps
      // to a new random spot, different from the one just clicked (FR-004).
      placeContinueButton();
    }
  }
});

window.reminderOverlay.onShow((payload) => {
  completed = false;
  minWatchMet = false;
  clickRequirement = window.ReminderHarden.createClickRequirement();
  // The overlay's first visible moment — countdown included — starts the
  // beep; finishOnce() stops it at the completing click (FR-008).
  beep.start();
  continueBtn.disabled = true;
  continueBtn.hidden = true;
  captionEl.textContent = payload.caption || '';
  renderMedia(payload);
  startCountdown(Number(payload.minWatchSec) || 10);
});
