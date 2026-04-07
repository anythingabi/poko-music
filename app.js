// =================================================================
// POKO MUSIC APP — app.js (Backend Connected)
// Features: Toasts, Shuffle, Repeat, Now Playing, Visualizer,
//           Playlists, UI Polish, Global Node.js Backend
// =================================================================

// --- Global State ---
// Dynamically determine API URL based on where the app is being viewed
let API_URL;
if (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost' || window.location.protocol === 'file:') {
    // Local development (forces connection to the local Node.js server)
    API_URL = 'http://127.0.0.1:5055/api';
} else {
    // Production (Glitch, etc) - use the live domain automatically
    API_URL = `${window.location.origin}/api`;
}
let currentUser = JSON.parse(localStorage.getItem('poko_user')) || null;

let cachedSongsForSearch = [];
let likedSongsIds = [];
let isPlaying = false;
let currentPlaylist = [];
let currentTrackIndex = -1;
let isShuffled = false;
let repeatMode = 'off'; // 'off' | 'all' | 'one'
let playlists = [];
let pendingPlaylistSongId = null;
let serverOnline = false;
// Visualizer
let audioCtx = null, analyser = null, audioSrc = null, visAnimId = null;

// =================================================================
// TOAST SYSTEM
// =================================================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    const icons = { success: 'fa-circle-check', error: 'fa-circle-xmark', info: 'fa-circle-info', warning: 'fa-triangle-exclamation' };
    toast.innerHTML = `
        <i class="fa-solid ${icons[type] || icons.info}"></i>
        <span>${message}</span>
        <button class="toast-dismiss"><i class="fa-solid fa-xmark"></i></button>
        <div class="toast-progress-bar"></div>`;
    container.appendChild(toast);
    requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add('show')));
    const timer = setTimeout(() => dismissToast(toast), 3500);
    toast.querySelector('.toast-dismiss').addEventListener('click', () => { clearTimeout(timer); dismissToast(toast); });
}

function dismissToast(toast) {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 400);
}

function showConfirm(message, label = 'Delete', onConfirm) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = 'toast toast-confirm show';
    toast.innerHTML = `
        <i class="fa-solid fa-triangle-exclamation"></i>
        <span>${message}</span>
        <div class="toast-confirm-actions">
            <button class="confirm-yes">${label}</button>
            <button class="confirm-no">Cancel</button>
        </div>`;
    container.appendChild(toast);
    toast.querySelector('.confirm-yes').addEventListener('click', () => { toast.remove(); onConfirm(); });
    toast.querySelector('.confirm-no').addEventListener('click', () => toast.remove());
}

// =================================================================
// DOM REFERENCES
// =================================================================
const authSection      = document.getElementById('auth-section');
const uploadBtn        = document.getElementById('upload-btn');
const uploadModal      = document.getElementById('upload-modal');
const loginModal       = document.getElementById('login-modal');
const createPlModal    = document.getElementById('create-playlist-modal');
const addToPlModal     = document.getElementById('add-to-playlist-modal');
const nowPlayingScreen = document.getElementById('now-playing-screen');
const audioPlayer      = document.getElementById('audio-player');
const mainPlayBtn      = document.getElementById('main-play-btn');
const progressBar      = document.getElementById('progress-bar');
const currentTimeEl    = document.getElementById('current-time');
const totalTimeEl      = document.getElementById('total-time');
const volumeBar        = document.getElementById('volume-bar');
const mainTrackGrid    = document.getElementById('main-track-grid');
const shuffleBtn       = document.getElementById('shuffle-btn');
const repeatBtn        = document.getElementById('repeat-btn');
const canvas           = document.getElementById('visualizer-canvas');
const visCtx           = canvas ? canvas.getContext('2d') : null;

// =================================================================
// MODAL & NAVIGATION
// =================================================================
if (authSection) {
    authSection.addEventListener('click', (e) => {
        if (e.target.id === 'login-btn') {
            loginModal.querySelector('h2').innerText = 'Log In';
            loginModal.querySelector('button[type="submit"]').innerText = 'Log In';
            loginModal.dataset.mode = 'login';
            loginModal.classList.remove('hidden');
        }
        if (e.target.id === 'signup-btn') {
            loginModal.querySelector('h2').innerText = 'Sign Up';
            loginModal.querySelector('button[type="submit"]').innerText = 'Sign Up';
            loginModal.dataset.mode = 'signup';
            loginModal.classList.remove('hidden');
        }
        if (e.target.id === 'logout-btn') {
            currentUser = null;
            localStorage.removeItem('poko_user');
            updateAuthState();
            showToast('Logged out successfully', 'info');
        }
    });
}

if (uploadBtn) {
    uploadBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (!currentUser) { showToast('Please log in to upload music', 'error'); return; }
        uploadModal.classList.remove('hidden');
    });
}

const mobileUploadBtn = document.getElementById('mobile-upload-btn');
if (mobileUploadBtn) {
    mobileUploadBtn.addEventListener('click', (e) => {
        if (!currentUser) { showToast('Please log in to upload music', 'error'); return; }
        uploadModal.classList.remove('hidden');
    });
}

document.querySelectorAll('.close-btn').forEach(btn => btn.addEventListener('click', closeAllModals));
window.addEventListener('click', (e) => {
    if ([uploadModal, loginModal, createPlModal, addToPlModal].includes(e.target)) closeAllModals();
});
function closeAllModals() {
    [uploadModal, loginModal, createPlModal, addToPlModal].forEach(m => m && m.classList.add('hidden'));
}

const navBtns     = document.querySelectorAll('.nav-btn');
const tabContents = document.querySelectorAll('.tab-content');

navBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
        const liBtn = e.target.closest('.nav-btn');
        const targetId = liBtn.getAttribute('data-target');
        if (!targetId) return;
        e.preventDefault();
        navBtns.forEach(b => b.classList.remove('active'));
        liBtn.classList.add('active');
        
        tabContents.forEach(tab => {
            tab.classList.add('hidden');
            tab.classList.remove('active');
        });

        const targetTab = document.getElementById(targetId);
        if (targetTab) {
            targetTab.classList.remove('hidden');
            targetTab.classList.add('active');
        }

        if (targetId === 'community-tab') getCommunityUsers();
        if (targetId === 'discover') fetchSongs();
        if (targetId === 'library-tab') fetchSongs();
        if (targetId === 'liked-tab') renderLikedSongs();
        if (targetId === 'playlists-tab') renderPlaylists();
    });
});

// =================================================================
// AUTH
// =================================================================
function updateAuthState() {
    if (!authSection) return;
    const theme = localStorage.getItem('poko_theme') || 'dark';
    const themeIcon = theme === 'light' ? 'fa-sun' : 'fa-moon';
    if (currentUser) {
        authSection.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;">
                <span class="user-email-display" title="${currentUser.email}">Hi, ${currentUser.email}</span>
                <button class="btn btn-outline" id="logout-btn">Log Out</button>
            </div>
        `;
        document.getElementById('logout-btn').onclick = logout;
        if (uploadBtn) uploadBtn.style.display = 'block';
    } else {
        authSection.innerHTML = `
            <button class="icon-btn" id="theme-toggle" style="margin-right:8px;" title="Toggle Theme"><i class="fa-solid ${themeIcon}"></i></button>
            <button class="btn btn-outline" id="signup-btn">Sign up</button>
            <button class="btn btn-primary" id="login-btn">Log in</button>`;
        if (uploadBtn) {
            uploadBtn.style.display = 'none';
            uploadModal.classList.add('hidden');
        }
    }
    applyTheme();
    const tt = document.getElementById('theme-toggle');
    if (tt) tt.addEventListener('click', toggleTheme);
}

function applyTheme() {
    const theme = localStorage.getItem('poko_theme') || 'dark';
    if (theme === 'light') document.documentElement.setAttribute('data-theme', 'light');
    else document.documentElement.removeAttribute('data-theme');
}

function toggleTheme() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    localStorage.setItem('poko_theme', isLight ? 'dark' : 'light');
    updateAuthState();
}

updateAuthState();

document.getElementById('login-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    const mode  = loginModal.dataset.mode || 'login';
    const btn   = e.target.querySelector('button[type="submit"]');
    
    if (email && password) {
        btn.innerText = 'Please wait...'; btn.disabled = true;
        
        currentUser = { email, uid: Date.now().toString() };
        localStorage.setItem('poko_user', JSON.stringify(currentUser));
        
        try {
            // Sync user with backend for tracking
            await fetch(`${API_URL}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(currentUser)
            });
            
            showToast(mode === 'signup' ? `Welcome to Poko, ${email}! 🎵` : `Welcome back!`, 'success');
            updateAuthState();
            closeModal('login-modal');
            e.target.reset();
            getCommunityUsers(); // Refresh community list
        } catch (err) {
            console.error('Sync failed:', err);
            // Still log in locally even if sync fails
            updateAuthState();
            closeModal('login-modal');
        } finally {
            btn.innerText = mode === 'signup' ? 'Sign Up' : 'Log In';
            btn.disabled = false;
        }
    }
});

/**
 * Fetch and display registered community emails
 */
async function getCommunityUsers() {
    try {
        const res = await fetch(`${API_URL}/users`);
        const users = await res.json();
        const container = document.getElementById('community-list');
        if (!container) return;

        if (!users || users.length === 0) {
            container.innerHTML = '<p class="empty-msg">No members yet.</p>';
            return;
        }

        const fragment = document.createDocumentFragment();
        users.forEach(u => {
            const div = document.createElement('div');
            div.className = 'user-card';
            div.innerHTML = `
                <div class="user-avatar">${u.email[0].toUpperCase()}</div>
                <div class="user-info">
                    <p class="user-email">${u.email}</p>
                    <p class="user-status">Active ${formatTimeAgo(u.lastSeen)}</p>
                </div>
            `;
            fragment.appendChild(div);
        });
        container.innerHTML = '';
        container.appendChild(fragment);
    } catch (error) {
        console.error('Error fetching users:', error);
    }
}

function formatTimeAgo(dateString) {
    if (!dateString) return '';
    const now = new Date();
    const past = new Date(dateString);
    const diff = Math.floor((now - past) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
}


// =================================================================
// UPLOAD
// =================================================================
document.getElementById('upload-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentUser) { showToast('Please log in to upload', 'error'); return; }
    
    const title     = document.getElementById('song-title').value;
    const artist    = document.getElementById('artist-name').value;
    const audioFile = document.getElementById('audio-file').files[0];
    const coverFile = document.getElementById('cover-file').files[0];
    const btn       = e.target.querySelector('button[type="submit"]');
    
    if (!audioFile) { showToast('Please select an audio file', 'warning'); return; }

    const formData = new FormData();
    formData.append('title', title);
    formData.append('artist', artist);
    formData.append('audio', audioFile);
    if (coverFile) formData.append('cover', coverFile);
    formData.append('uploadedBy', currentUser.uid);

    btn.innerText = 'Uploading to Server...'; btn.disabled = true;
    
    try {
        const response = await fetch(`${API_URL}/upload`, {
            method: 'POST',
            body: formData
        });
        
        if (!response.ok) {
            // Try to get error message from server
            const errorData = await response.json().catch(() => ({}));
            throw new Error(errorData.error || 'Server upload failed');
        }
        
        showToast(`"${title}" is now LIVE! 🚀`, 'success');
        uploadModal.classList.add('hidden');
        e.target.reset();
        fetchSongs(); 
    } catch (err) {
        showToast('Upload failed: ' + err.message, 'error');
    } finally {
        btn.innerText = 'Upload Track'; btn.disabled = false;
    }
});


// =================================================================
// LIKED SONGS
// =================================================================
async function toggleLike(songId) {
    const wasLiked = likedSongsIds.includes(songId);
    if (wasLiked) { likedSongsIds = likedSongsIds.filter(id => id !== songId); showToast('Removed from Liked Songs', 'info'); }
    else           { likedSongsIds.push(songId); showToast('Added to Liked Songs ❤️', 'success'); }
    await localforage.setItem('poko_likes', likedSongsIds);

    document.querySelectorAll(`.like-btn[data-id="${songId}"], .action-btn.like-btn[data-id="${songId}"]`).forEach(btn => {
        const liked = likedSongsIds.includes(songId);
        btn.innerHTML = `<i class="${liked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>`;
        btn.classList.toggle('liked', liked);
        btn.classList.toggle('active', liked);
        triggerPop(btn);
    });

    if (document.getElementById('liked-tab').classList.contains('active')) renderLikedSongs();
}

function triggerPop(el) {
    el.classList.remove('pop');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('pop')));
    el.addEventListener('animationend', () => el.classList.remove('pop'), { once: true });
}

// =================================================================
// TRACK CARD
// =================================================================
function createTrackCard(song, showDelete = false, onDelete = null) {
    const card = document.createElement('div');
    card.className = 'track-item';
    card.dataset.songId = song.id;
    const isLiked = likedSongsIds.includes(song.id);

    let actionsHTML = `
        <button class="action-btn like-btn ${isLiked ? 'liked' : ''}" data-id="${song.id}" title="Like">
            <i class="${isLiked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
        </button>
        <button class="action-btn add-pl-btn" data-id="${song.id}" title="Add to Playlist">
            <i class="fa-solid fa-plus"></i>
        </button>
        <a href="${API_URL}/download/${song.id}" class="action-btn" title="Download Music">
            <i class="fa-solid fa-download"></i>
        </a>`;
    if (showDelete) actionsHTML += `<button class="action-btn delete-btn" data-id="${song.id}" title="Delete"><i class="fa-solid fa-trash"></i></button>`;

    card.innerHTML = `
        <div class="track-item-img" title="Play">
            <img src="${song.coverUrl || 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?w=500&auto=format&fit=crop&q=60'}" alt="Cover">
            <div class="play-btn-small"><i class="fa-solid fa-play"></i></div>
        </div>
        <div class="track-item-info">
            <h3>${song.title}</h3>
            <p>${song.artist}</p>
        </div>
        <div class="track-item-actions">${actionsHTML}</div>`;

    card.addEventListener('click', (e) => { if (!e.target.closest('.action-btn')) playSong(song); });
    card.querySelector('.like-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleLike(song.id); });
    card.querySelector('.add-pl-btn').addEventListener('click', (e) => { e.stopPropagation(); openAddToPlaylistModal(song.id); });
    if (showDelete && onDelete) {
        card.querySelector('.delete-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            showConfirm(`Delete "${song.title}" for everyone?`, 'Delete Forever', () => onDelete(song.id));
        });
    }
    return card;
}

// =================================================================
// FETCH & DISPLAY TRACKS
// =================================================================
async function fetchSongs() {
    if (!mainTrackGrid) return;
    mainTrackGrid.innerHTML = '<p class="empty-msg">Fetching global library...</p>';
    cachedSongsForSearch = [];
    
    try {
        likedSongsIds = await localforage.getItem('poko_likes') || [];
        
        const response = await fetch(`${API_URL}/tracks`);
        if (!response.ok) throw new Error('Server unreachable');
        const songs = await response.json();
        
        mainTrackGrid.innerHTML = '';
        if (!songs.length) { 
            mainTrackGrid.innerHTML = '<p class="empty-msg">The global library is empty. Be the first to upload!</p>'; 
            return; 
        }

        const fragment = document.createDocumentFragment();
        songs.forEach(song => {
            cachedSongsForSearch.push(song);
            const card = createTrackCard(song, true, async (deleteId) => {
                try {
                    const res = await fetch(`${API_URL}/tracks/${deleteId}`, { method: 'DELETE' });
                    if (res.ok) {
                        showToast('Track deleted from server', 'info');
                        fetchSongs();
                    }
                } catch (err) { showToast('Delete failed', 'error'); }
            });
            
            // Optimization: Add loading="lazy" to dynamic images
            const img = card.querySelector('img');
            if (img) img.setAttribute('loading', 'lazy');
            
            fragment.appendChild(card);
        });
        mainTrackGrid.appendChild(fragment);
        highlightActiveCard();
    } catch (err) {
        mainTrackGrid.innerHTML = '<p class="empty-msg" style="color:#ef4444">Connect to server to see global music.</p>';
        showToast('Server is Offline', 'error');
    }
}

function highlightActiveCard() {
    const activeSongId = currentPlaylist[currentTrackIndex]?.id;
    document.querySelectorAll('.track-item').forEach(c => c.classList.toggle('currently-playing', c.dataset.songId === activeSongId));
}

function renderLikedSongs() {
    const grid = document.getElementById('liked-results-grid');
    if (!grid) return;
    const liked = cachedSongsForSearch.filter(s => likedSongsIds.includes(s.id));
    grid.innerHTML = '';
    if (!liked.length) { grid.innerHTML = '<p class="empty-msg">You haven\'t liked any songs yet.</p>'; return; }
    liked.forEach(s => grid.appendChild(createTrackCard(s)));
}

// =================================================================
// SEARCH
// =================================================================
document.getElementById('search-input')?.addEventListener('input', (e) => {
    const q    = e.target.value.toLowerCase().trim();
    const grid = document.getElementById('search-results-grid');
    if (!grid) return;
    if (!q) { grid.innerHTML = '<p class="empty-msg">Type a song or artist to begin searching.</p>'; return; }
    const res = cachedSongsForSearch.filter(s => s.title.toLowerCase().includes(q) || s.artist.toLowerCase().includes(q));
    grid.innerHTML = '';
    if (!res.length) { grid.innerHTML = '<p class="empty-msg">No results found.</p>'; return; }
    res.forEach(s => grid.appendChild(createTrackCard(s)));
});

// =================================================================
// AUDIO VISUALIZER
// =================================================================
function initVisualizer() {
    if (audioCtx || !audioPlayer) return;
    try {
        audioCtx  = new (window.AudioContext || window.webkitAudioContext)();
        analyser  = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        audioSrc  = audioCtx.createMediaElementSource(audioPlayer);
        audioSrc.connect(analyser);
        analyser.connect(audioCtx.destination);
    } catch(e) { console.warn("Visualizer init failed:", e); }
}

function startVisualizer() {
    if (!analyser || !canvas || !visCtx) return;
    if (visAnimId) cancelAnimationFrame(visAnimId);
    const bufLen  = analyser.frequencyBinCount;
    const data    = new Uint8Array(bufLen);
    function draw() {
        visAnimId = requestAnimationFrame(draw);
        analyser.getByteFrequencyData(data);
        canvas.width  = canvas.offsetWidth;
        canvas.height = canvas.offsetHeight;
        visCtx.clearRect(0, 0, canvas.width, canvas.height);
        const barW = (canvas.width / bufLen) * 1.8;
        let x = 0;
        for (let i = 0; i < bufLen; i++) {
            const h   = (data[i] / 255) * canvas.height;
            const hue = 30 + (i / bufLen) * 20;
            visCtx.fillStyle = `hsla(${hue}, 95%, 58%, 0.85)`;
            visCtx.fillRect(x, canvas.height - h, Math.max(barW - 2, 1), h);
            x += barW + 1;
        }
    }
    draw();
}

function stopVisualizer() {
    if (visAnimId) { cancelAnimationFrame(visAnimId); visAnimId = null; }
    if (canvas && canvas.width) { visCtx.clearRect(0, 0, canvas.width, canvas.height); }
}

// =================================================================
// SHUFFLE & REPEAT
// =================================================================
shuffleBtn?.addEventListener('click', () => {
    isShuffled = !isShuffled;
    shuffleBtn.classList.toggle('active', isShuffled);
    document.getElementById('np-shuffle-btn')?.classList.toggle('active', isShuffled);
    showToast(isShuffled ? 'Shuffle On 🔀' : 'Shuffle Off', 'info');
});

document.getElementById('np-shuffle-btn')?.addEventListener('click', () => shuffleBtn?.click());

function cycleRepeat() {
    const states = ['off', 'all', 'one'];
    repeatMode = states[(states.indexOf(repeatMode) + 1) % 3];
    updateRepeatUI();
    const labels = { off: 'Repeat Off', all: 'Repeat All 🔁', one: 'Repeat One 🔂' };
    showToast(labels[repeatMode], 'info');
}

function updateRepeatUI() {
    [repeatBtn, document.getElementById('np-repeat-btn')].forEach(btn => {
        if (!btn) return;
        btn.classList.toggle('active', repeatMode !== 'off');
        const badge = btn.querySelector('.repeat-one-badge');
        if (repeatMode === 'one') {
            if (!badge) { const b = document.createElement('span'); b.className = 'repeat-one-badge'; b.textContent = '1'; btn.appendChild(b); }
        } else {
            if (badge) badge.remove();
        }
    });
}

repeatBtn?.addEventListener('click', cycleRepeat);
document.getElementById('np-repeat-btn')?.addEventListener('click', cycleRepeat);

// =================================================================
// NOW PLAYING SCREEN
// =================================================================
function openNowPlaying() { nowPlayingScreen?.classList.remove('hidden'); }
function closeNowPlaying() { nowPlayingScreen?.classList.add('hidden'); }

document.getElementById('player-cover-btn')?.addEventListener('click', openNowPlaying);
document.getElementById('open-np-btn')?.addEventListener('click', openNowPlaying);
document.getElementById('np-close-btn')?.addEventListener('click', closeNowPlaying);

audioPlayer?.addEventListener('timeupdate', () => {
    const ct = audioPlayer.currentTime, dur = audioPlayer.duration;
    if (!dur) return;
    const pct = (ct / dur) * 100;
    if (progressBar) {
        progressBar.value = pct;
        progressBar.style.setProperty('--pos', `${pct}%`);
    }
    const npBar = document.getElementById('np-progress-bar');
    if (npBar) {
        npBar.value = pct;
        npBar.style.setProperty('--pos', `${pct}%`);
    }
    if (currentTimeEl) currentTimeEl.innerText = formatTime(ct);
    if (totalTimeEl) totalTimeEl.innerText   = formatTime(dur);
    const npCt = document.getElementById('np-current-time');
    const npTt = document.getElementById('np-total-time');
    if (npCt) npCt.innerText = formatTime(ct);
    if (npTt) npTt.innerText   = formatTime(dur);
});

progressBar?.addEventListener('input', (e) => {
    if (audioPlayer.duration) {
        audioPlayer.currentTime = (e.target.value / 100) * audioPlayer.duration;
        progressBar.style.setProperty('--pos', `${e.target.value}%`);
    }
});

document.getElementById('np-progress-bar')?.addEventListener('input', (e) => {
    if (audioPlayer.duration) {
        audioPlayer.currentTime = (e.target.value / 100) * audioPlayer.duration;
        e.target.style.setProperty('--pos', `${e.target.value}%`);
    }
});

volumeBar?.addEventListener('input', (e) => {
    audioPlayer.volume = e.target.value / 100;
    const npVol = document.getElementById('np-volume-bar');
    if (npVol) npVol.value = e.target.value;
});
document.getElementById('np-volume-bar')?.addEventListener('input', (e) => {
    audioPlayer.volume = e.target.value / 100;
    if (volumeBar) volumeBar.value = e.target.value;
});

document.getElementById('player-like-btn')?.addEventListener('click', (e) => {
    const id = e.currentTarget.getAttribute('data-id');
    if (id) toggleLike(id);
});
document.getElementById('np-like-btn')?.addEventListener('click', (e) => {
    const id = e.currentTarget.getAttribute('data-id');
    if (id) toggleLike(id);
});

// =================================================================
// MUSIC PLAYER
// =================================================================
function playSong(song) {
    initVisualizer();

    document.getElementById('current-title').innerText  = song.title;
    document.getElementById('current-artist').innerText = song.artist;
    document.getElementById('current-cover').src        = song.coverUrl || '';

    const npCover = document.getElementById('np-cover');
    const npTitle = document.getElementById('np-title');
    const npArtist = document.getElementById('np-artist');
    const npBg = document.getElementById('np-background');
    if (npCover) npCover.src = song.coverUrl || '';
    if (npTitle) npTitle.innerText = song.title;
    if (npArtist) npArtist.innerText = song.artist;
    if (npBg) npBg.style.backgroundImage = `url('${song.coverUrl || ''}')`;

    if (document.getElementById('liked-tab').classList.contains('active')) {
        currentPlaylist = cachedSongsForSearch.filter(s => likedSongsIds.includes(s.id));
    } else if (!document.getElementById('playlist-detail-tab').classList.contains('active')) {
        currentPlaylist = [...cachedSongsForSearch];
    }
    currentTrackIndex = currentPlaylist.findIndex(s => s.id === song.id);

    const liked = likedSongsIds.includes(song.id);
    ['player-like-btn', 'np-like-btn'].forEach(id => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.setAttribute('data-id', song.id);
        btn.innerHTML = `<i class="${liked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>`;
        btn.classList.toggle('liked', liked);
        btn.classList.toggle('active', liked);
    });

    audioPlayer.src = song.audioUrl;
    
    // Sync volume with current slider value
    if (volumeBar) audioPlayer.volume = volumeBar.value / 100;
    
    audioPlayer.play().then(() => {
        // Ensure AudioContext is active (browsers often suspend it)
        if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume();
        }
        isPlaying = true;
        setPlayIcon(true);
        document.getElementById('current-cover')?.classList.add('spinning');
        document.getElementById('np-cover')?.classList.add('spinning');
        startVisualizer();
        highlightActiveCard();
    }).catch(err => showToast('Playback error: ' + err.message, 'error'));
}

function setPlayIcon(playing) {
    const icon = playing ? 'fa-pause' : 'fa-play';
    if (mainPlayBtn) mainPlayBtn.innerHTML = `<i class="fa-solid ${icon}"></i>`;
    const npPlay = document.getElementById('np-play-btn');
    if (npPlay) npPlay.innerHTML = `<i class="fa-solid ${icon}"></i>`;
}

function togglePlayPause() {
    if (!audioPlayer.src || audioPlayer.src.endsWith(window.location.href)) return;
    if (isPlaying) {
        audioPlayer.pause();
        isPlaying = false;
        setPlayIcon(false);
        document.getElementById('current-cover')?.classList.remove('spinning');
        document.getElementById('np-cover')?.classList.remove('spinning');
        stopVisualizer();
    } else {
        // Ensure Context is resumed before playing
        if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume();
        }
        audioPlayer.play();
        isPlaying = true;
        setPlayIcon(true);
        document.getElementById('current-cover')?.classList.add('spinning');
        document.getElementById('np-cover')?.classList.add('spinning');
        startVisualizer();
    }
}

mainPlayBtn?.addEventListener('click', togglePlayPause);
document.getElementById('np-play-btn')?.addEventListener('click', togglePlayPause);

function playNextSong() {
    if (!currentPlaylist.length) return;
    if (repeatMode === 'one') { audioPlayer.currentTime = 0; audioPlayer.play(); return; }
    if (isShuffled) {
        let r;
        do { r = Math.floor(Math.random() * currentPlaylist.length); } while (currentPlaylist.length > 1 && r === currentTrackIndex);
        currentTrackIndex = r;
    } else {
        currentTrackIndex++;
        if (currentTrackIndex >= currentPlaylist.length) {
            if (repeatMode === 'all') currentTrackIndex = 0;
            else { 
                isPlaying = false; setPlayIcon(false); 
                document.getElementById('current-cover')?.classList.remove('spinning'); 
                document.getElementById('np-cover')?.classList.remove('spinning'); 
                stopVisualizer(); return; 
            }
        }
    }
    playSong(currentPlaylist[currentTrackIndex]);
}

function playPrevSong() {
    if (!currentPlaylist.length) return;
    if (audioPlayer.currentTime > 3) { audioPlayer.currentTime = 0; return; }
    currentTrackIndex = (currentTrackIndex - 1 + currentPlaylist.length) % currentPlaylist.length;
    playSong(currentPlaylist[currentTrackIndex]);
}

document.getElementById('next-btn')?.addEventListener('click', playNextSong);
document.getElementById('prev-btn')?.addEventListener('click', playPrevSong);
document.getElementById('np-next-btn')?.addEventListener('click', playNextSong);
document.getElementById('np-prev-btn')?.addEventListener('click', playPrevSong);

audioPlayer?.addEventListener('ended', () => {
    isPlaying = false;
    document.getElementById('current-cover')?.classList.remove('spinning');
    document.getElementById('np-cover')?.classList.remove('spinning');
    playNextSong();
});

// =================================================================
// PLAYLISTS
// =================================================================
async function loadPlaylists() {
    playlists = await localforage.getItem('poko_playlists') || [];
}

function renderPlaylists() {
    const grid = document.getElementById('playlists-grid');
    if (!grid) return;
    grid.innerHTML = '';
    if (!playlists.length) { grid.innerHTML = '<p class="empty-msg">No playlists yet. Create one!</p>'; return; }
    playlists.forEach(pl => {
        const card = document.createElement('div');
        card.className = 'playlist-card';
        card.innerHTML = `
            <div class="playlist-card-icon"><i class="fa-solid fa-music"></i></div>
            <div class="playlist-card-info">
                <h4>${pl.name}</h4>
                <p>${pl.songIds.length} song${pl.songIds.length !== 1 ? 's' : ''}</p>
            </div>
            <button class="action-btn delete-playlist-btn" title="Delete playlist"><i class="fa-solid fa-trash"></i></button>`;
        card.addEventListener('click', (e) => {
            if (e.target.closest('.delete-playlist-btn')) {
                showConfirm(`Delete "${pl.name}"?`, 'Delete', async () => {
                    playlists = playlists.filter(p => p.id !== pl.id);
                    await localforage.setItem('poko_playlists', playlists);
                    showToast(`"${pl.name}" deleted`, 'info');
                    renderPlaylists();
                });
                return;
            }
            openPlaylistDetail(pl.id);
        });
        grid.appendChild(card);
    });
}

function openPlaylistDetail(playlistId) {
    const pl = playlists.find(p => p.id === playlistId);
    if (!pl) return;
    document.getElementById('playlist-detail-name').innerText  = pl.name;
    document.getElementById('playlist-detail-count').innerText = `${pl.songIds.length} song${pl.songIds.length !== 1 ? 's' : ''}`;

    const trackGrid = document.getElementById('playlist-detail-tracks');
    if (!trackGrid) return;
    trackGrid.innerHTML = '';
    const songs = cachedSongsForSearch.filter(s => pl.songIds.includes(s.id));
    if (!songs.length) { trackGrid.innerHTML = '<p class="empty-msg">No songs in this playlist yet.</p>'; }
    else songs.forEach(s => {
        const card = createTrackCard(s, false);
        const actions = card.querySelector('.track-item-actions');
        const removeBtn = document.createElement('button');
        removeBtn.className = 'action-btn';
        removeBtn.title = 'Remove from playlist';
        removeBtn.innerHTML = '<i class="fa-solid fa-minus"></i>';
        removeBtn.addEventListener('click', async (e) => {
            e.stopPropagation();
            pl.songIds = pl.songIds.filter(id => id !== s.id);
            await localforage.setItem('poko_playlists', playlists);
            showToast('Removed from playlist', 'info');
            openPlaylistDetail(playlistId);
        });
        actions.appendChild(removeBtn);
        trackGrid.appendChild(card);
    });

    document.getElementById('play-all-playlist-btn').onclick = () => {
        if (!songs.length) { showToast('Playlist is empty', 'warning'); return; }
        currentPlaylist = songs;
        currentTrackIndex = 0;
        tabContents.forEach(t => { t.classList.toggle('active', t.id === 'playlist-detail-tab'); t.classList.toggle('hidden', t.id !== 'playlist-detail-tab'); });
        playSong(currentPlaylist[0]);
    };

    tabContents.forEach(t => { t.classList.toggle('active', t.id === 'playlist-detail-tab'); t.classList.toggle('hidden', t.id !== 'playlist-detail-tab'); });
}

document.getElementById('back-to-playlists')?.addEventListener('click', () => {
    tabContents.forEach(t => { t.classList.toggle('active', t.id === 'playlists-tab'); t.classList.toggle('hidden', t.id !== 'playlists-tab'); });
    navBtns.forEach(b => b.classList.toggle('active', b.getAttribute('data-target') === 'playlists-tab'));
    renderPlaylists();
});

document.getElementById('create-playlist-btn')?.addEventListener('click', () => createPlModal.classList.remove('hidden'));
document.getElementById('create-playlist-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('playlist-name').value.trim();
    if (!name) return;
    const pl = { id: Date.now().toString(), name, songIds: [], createdAt: new Date().toISOString() };
    playlists.unshift(pl);
    await localforage.setItem('poko_playlists', playlists);
    showToast(`"${name}" created! 🎵`, 'success');
    createPlModal.classList.add('hidden');
    e.target.reset();
    renderPlaylists();
});

function openAddToPlaylistModal(songId) {
    pendingPlaylistSongId = songId;
    const list = document.getElementById('add-to-playlist-list');
    if (!list) return;
    list.innerHTML = '';
    if (!playlists.length) {
        list.innerHTML = '<p class="empty-msg" style="margin-top:16px;">No playlists yet.<br>Create one in the Playlists tab.</p>';
    } else {
        playlists.forEach(pl => {
            const item = document.createElement('div');
            item.className = 'playlist-picker-item';
            item.innerHTML = `<div class="pick-icon"><i class="fa-solid fa-music"></i></div><span>${pl.name}</span><small style="margin-left:auto;color:var(--text-subdued)">${pl.songIds.length} songs</small>`;
            item.addEventListener('click', async () => {
                if (pl.songIds.includes(songId)) { showToast('Already in this playlist', 'warning'); return; }
                pl.songIds.push(songId);
                await localforage.setItem('poko_playlists', playlists);
                showToast(`Added to "${pl.name}" ✅`, 'success');
                addToPlModal.classList.add('hidden');
            });
            list.appendChild(item);
        });
    }
    addToPlModal.classList.remove('hidden');
}

// =================================================================
// UTILITIES
// =================================================================
function formatTime(s) {
    if (isNaN(s)) return '0:00';
    const m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return `${m}:${sec < 10 ? '0' : ''}${sec}`;
}

// --- Server Status Check ---
async function checkServerStatus() {
    const statusEl = document.getElementById('server-status');
    const textEl   = document.getElementById('status-text');
    if (!statusEl || !textEl) return;
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000); // 3s strict timeout

    try {
        console.log(`[Poko] Checking status at: ${API_URL}/status`);
        const res = await fetch(`${API_URL}/status?t=${Date.now()}`, { signal: controller.signal });
        clearTimeout(timeoutId);
        
        if (res.ok) {
            serverOnline = true;
            statusEl.classList.add('online');
            statusEl.classList.remove('offline', 'checking');
            textEl.innerText = 'Online';
        } else {
            console.warn(`[Poko] Server responded with error, marking as Offline.`);
            throw new Error('Server returned non-ok status');
        }
    } catch (e) {
        clearTimeout(timeoutId);
        console.error(`[Poko] Server unreachable at ${API_URL}:`, e.message || 'Error occurred');
        serverOnline = false;
        statusEl.classList.add('offline');
        statusEl.classList.remove('online', 'checking');
        textEl.innerText = 'Offline';
    }
}

// INIT
document.addEventListener('DOMContentLoaded', async () => {
    applyTheme();
    
    // Parallelize initialization logic with error handling to avoid "Checking..." hangs
    Promise.all([
        loadPlaylists().catch(e => console.warn("Playlist load error:", e)),
        fetchSongs().catch(e => console.warn("Song fetch error:", e)),
        checkServerStatus().catch(e => console.warn("Server check error:", e))
    ]).then(() => {
        console.log("✅ POKO: Initialization complete.");
    }).catch(e => {
        console.error("❌ POKO: Fatal init error:", e);
    });
    
    setInterval(checkServerStatus, 5000); // Check every 5s
});
