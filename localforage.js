// POKO LocalForage Shim (Offline-First)
// This is a lightweight replacement for localforage that uses localStorage
// to ensure the app works even when CDNs are blocked.

window.localforage = {
    _name: 'poko_shim',
    getItem: async function(key) {
        try {
            const val = localStorage.getItem(key);
            if (!val) return null;
            // Attempt to parse as JSON, but return as-is if it fails (safe fallback)
            try { return JSON.parse(val); } catch (e) { return val; }
        } catch (e) {
            console.error('LocalForage Shim Error (getItem):', e);
            return null;
        }
    },
    setItem: async function(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return value;
        } catch (e) {
            console.error('LocalForage Shim Error (setItem):', e);
            return value;
        }
    },
    removeItem: async function(key) {
        try {
            localStorage.removeItem(key);
        } catch (e) {
            console.error('LocalForage Shim Error (removeItem):', e);
        }
    },
    clear: async function() {
        try {
            localStorage.clear();
        } catch (e) {
            console.error('LocalForage Shim Error (clear):', e);
        }
    }
};

console.log('✅ POKO: LocalForage shim initialized (Offline Mode)');
