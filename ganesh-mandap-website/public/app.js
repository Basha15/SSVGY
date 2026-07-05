let siteData = null;
let activeGallery = 'All';

const audio = document.getElementById('mantraAudio');
const audioToggle = document.getElementById('audioToggle');
const notifyToggle = document.getElementById('notifyToggle');
const themeToggle = document.getElementById('themeToggle');
let fallbackAudio = null;
let fallbackPlaying = false;

applySavedTheme();
loadSite();
setupAudio();
setupNotifications();
setupThemeToggle();

async function loadSite() {
  const response = await fetch('/api/site');
  siteData = await response.json();
  renderSettings(siteData.settings);
  renderAnnouncements(siteData.announcements);
  renderPeople('leadersList', siteData.leaders);
  renderPeople('membersList', siteData.members);
  renderGallery(siteData.gallery);
  startCountdown(siteData.settings.chaturthi_date);
}

function renderSettings(settings) {
  document.title = settings.mandap_name;
  document.getElementById('mandapName').textContent = settings.mandap_name;
  document.getElementById('aboutText').textContent = settings.about;
  document.getElementById('address').textContent = settings.address;
  document.getElementById('phone').textContent = settings.phone;
  document.getElementById('phone').href = `tel:${settings.phone}`;
  document.getElementById('mapFrame').src = settings.map_embed;
  document.getElementById('eventDate').textContent = formatDate(settings.chaturthi_date);
}

function renderAnnouncements(items) {
  document.getElementById('announcementsList').innerHTML = items.map(item => `
    <article class="announcement-card">
      <h4>${escapeHtml(item.title)}</h4>
      <p>${escapeHtml(item.body)}</p>
    </article>
  `).join('');
}

function renderPeople(targetId, people) {
  document.getElementById(targetId).innerHTML = people.map(person => {
    const initials = person.name.split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();
    return `
      <article class="person-card">
        ${person.photo ? `<img class="avatar" src="${person.photo}" alt="${escapeHtml(person.name)}">` : `<div class="avatar">${escapeHtml(initials)}</div>`}
        <div>
          <h4>${escapeHtml(person.name)}</h4>
          <p>${escapeHtml(person.role)}</p>
          <a href="tel:${escapeHtml(person.phone)}">${escapeHtml(person.phone)}</a>
        </div>
      </article>
    `;
  }).join('');
}

function renderGallery(items) {
  const sections = ['All', 'Our Group Members', 'Ganesh 2025', 'Ganesh 2024', 'Ganesh 2022'];
  const tabs = document.getElementById('galleryTabs');
  tabs.innerHTML = sections.map(section => `
    <button type="button" class="${section === activeGallery ? 'active' : ''}" data-section="${section}">${section}</button>
  `).join('');
  tabs.querySelectorAll('button').forEach(button => {
    button.addEventListener('click', () => {
      activeGallery = button.dataset.section;
      renderGallery(items);
    });
  });
  const visible = activeGallery === 'All' ? items : items.filter(item => item.section === activeGallery);
  document.getElementById('galleryGrid').innerHTML = visible.length ? visible.map(item => `
    <article class="photo-card">
      <img src="${item.image}" alt="${escapeHtml(item.title)}">
      <strong>${escapeHtml(item.title)} - ${escapeHtml(item.section)}</strong>
    </article>
  `).join('') : `<p class="lead-text">Photos will be added soon.</p>`;
}

function setupAudio() {
  audio.volume = 0.35;
  audioToggle.textContent = 'Play Mantra';
  audioToggle.addEventListener('click', async () => {
    if (!audio.paused || fallbackPlaying) {
      audio.pause();
      stopFallbackTone();
      audioToggle.textContent = 'Play Mantra';
      return;
    }

    startFallbackTone();
    audioToggle.textContent = 'Pause Mantra';

    try {
      audio.currentTime = 0;
      await audio.play();
      stopFallbackTone();
      audioToggle.textContent = 'Pause Mantra';
    } catch {
      audioToggle.textContent = 'Pause Mantra';
    }
  });
}

function startFallbackTone() {
  if (fallbackPlaying) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  const context = new AudioContext();
  const gain = context.createGain();
  gain.gain.value = 0.045;
  gain.connect(context.destination);
  const oscillators = [136.1, 204.15, 272.2].map(frequency => {
    const oscillator = context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    oscillator.connect(gain);
    oscillator.start();
    return oscillator;
  });
  fallbackAudio = { context, oscillators };
  fallbackPlaying = true;
}

function stopFallbackTone() {
  if (!fallbackAudio) {
    fallbackPlaying = false;
    return;
  }
  fallbackAudio.oscillators.forEach(oscillator => oscillator.stop());
  fallbackAudio.context.close();
  fallbackAudio = null;
  fallbackPlaying = false;
}

function setupNotifications() {
  if (!notifyToggle) return;
  if (!('Notification' in window)) {
    notifyToggle.textContent = 'No Notify';
    notifyToggle.disabled = true;
    return;
  }
  notifyToggle.textContent = Notification.permission === 'granted' ? 'Notified' : 'Notify';
  notifyToggle.addEventListener('click', async () => {
    const permission = await Notification.requestPermission();
    notifyToggle.textContent = permission === 'granted' ? 'Notified' : 'Notify';
    if (permission === 'granted') {
      new Notification('Sri Siddi Vinayaka Youth Association', {
        body: 'You will receive Ganesh Utsav updates here.'
      });
    }
  });
}

function setupThemeToggle() {
  if (!themeToggle) return;
  updateThemeButton();
  themeToggle.addEventListener('click', () => {
    const nextTheme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    document.body.dataset.theme = nextTheme;
    localStorage.setItem('theme', nextTheme);
    updateThemeButton();
  });
}

function applySavedTheme() {
  const savedTheme = localStorage.getItem('theme') || 'light';
  document.body.dataset.theme = savedTheme;
}

function updateThemeButton() {
  themeToggle.textContent = document.body.dataset.theme === 'dark' ? 'Light' : 'Dark';
}

function startCountdown(dateValue) {
  const target = new Date(dateValue).getTime();
  const ids = ['days', 'hours', 'minutes', 'seconds'];
  if (Number.isNaN(target)) return;
  function tick() {
    const left = Math.max(0, target - Date.now());
    const values = [
      Math.floor(left / 86400000),
      Math.floor((left % 86400000) / 3600000),
      Math.floor((left % 3600000) / 60000),
      Math.floor((left % 60000) / 1000)
    ];
    values.forEach((value, index) => {
      document.getElementById(ids[index]).textContent = String(value).padStart(2, '0');
    });
  }
  tick();
  setInterval(tick, 1000);
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Will be announced';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date);
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}
