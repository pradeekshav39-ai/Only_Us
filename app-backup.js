import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';

import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  deleteUser
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';

import {
  getFirestore,
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  onSnapshot,
  serverTimestamp,
  where,
  limit,
  enableIndexedDbPersistence,
  arrayUnion,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

import {
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
  deleteObject
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-storage.js';

/* -------------------------------------------------------
   FIREBASE CONFIGURATION
   Keep your existing Firebase configuration here.
------------------------------------------------------- */

const firebaseConfig = {
  apiKey: "AIzaSyA4emkSWbsMBJ3pkdxZTLiqJ5tPgugwiyA",
  authDomain: "privatechatapp-b7983.firebaseapp.com",
  projectId: "privatechatapp-b7983",
  storageBucket: "privatechatapp-b7983.firebasestorage.app",
  messagingSenderId: "556796505020",
  appId: "1:556796505020:web:3f753aef107fd984be59b9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

try {
  enableIndexedDbPersistence(db).catch(() => {});
} catch (error) {
  console.log('Offline persistence unavailable:', error);
}

/* -------------------------------------------------------
   ONLY TWO ALLOWED USERS
------------------------------------------------------- */

const ALLOWED_UIDS = [
  'os4AGCScL5hb0EOf2LrmQ40xFid2',
  '4wNhrRNHBxP7yOqRuTdmAMfdRJo2'
];

let me = null;
let roomId = null;
let myProfile = {};
let messages = [];
let notes = [];
let replyTo = null;
let pinnedMessageId = null;
let typingTimer = null;
let presenceTimer = null;
let noteExpiryTimer = null;
let unsubscribeMessages = null;
let unsubscribeNotes = null;
let unsubscribeDailyEntries = null;
let dailyEntries = [];
let unsubscribePresence = null;
let unsubscribeTyping = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

const $ = id => document.getElementById(id);

function toast(message) {
  const element = $('toast');
  if (!element) return;

  element.textContent = message;
  element.classList.add('show');

  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    element.classList.remove('show');
  }, 2800);
}

function escapeHTML(value = '') {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[character]);
}

function formatTime(timestamp) {
  if (!timestamp) return '';

  const date = timestamp.toDate
    ? timestamp.toDate()
    : new Date(timestamp);

  return date.toLocaleString([], {
    hour: '2-digit',
    minute: '2-digit',
    day: 'numeric',
    month: 'short'
  });
}

function getOtherUid() {
  return ALLOWED_UIDS.find(uid => uid !== me?.uid);
}

function userDoc(uid) {
  return doc(db, 'users', uid);
}

function roomDoc() {
  return doc(db, 'rooms', roomId);
}

function messagesCollection() {
  return collection(db, 'rooms', roomId, 'messages');
}

function notesCollection() {
  return collection(db, 'rooms', roomId, 'notes');
}

function dailyEntriesCollection() {
  return collection(db, 'rooms', roomId, 'dailyEntries');
}

function setBusy(button, busy, label = 'Please wait…') {
  if (!button) return;

  if (busy) {
    button.dataset.oldText = button.textContent;
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    if (button.dataset.oldText) {
      button.textContent = button.dataset.oldText;
    }
  }
}

/* -------------------------------------------------------
   PAGE NAVIGATION
------------------------------------------------------- */

const pageNames = {
  home: 'Home',
  chat: 'Our Chat',
  notes: 'Our Space',
  saved: 'Saved Memories',
  archive: 'Archive',
  profile: 'Your Profile',
  settings: 'Settings'
};

function showPage(page) {
  document.querySelectorAll('.page').forEach(section => {
    section.classList.add('hidden');
  });

  const target = $('page-' + page);

  if (!target) {
    toast('This section is not available.');
    return;
  }

  target.classList.remove('hidden');

  document.querySelectorAll('#nav [data-page]').forEach(button => {
    button.classList.toggle('active', button.dataset.page === page);
  });

  if ($('pageHeading')) {
    $('pageHeading').textContent = pageNames[page] || page;
  }

  if (page === 'saved') loadSavedItems();
  if (page === 'archive') loadArchivedItems();
}

window.onlyUsShowPage = showPage;

$('nav')?.addEventListener('click', event => {
  const button = event.target.closest('[data-page]');
  if (!button) return;
  showPage(button.dataset.page);
});
/* -------------------------------------------------------
   LOGIN AND AUTHENTICATION
------------------------------------------------------- */

$('loginForm')?.addEventListener('submit', async event => {
  event.preventDefault();

  const button = event.currentTarget.querySelector('button[type="submit"]');
  setBusy(button, true, 'Logging in…');

  $('authError').textContent = '';

  try {
    const email = $('email').value.trim();
    const password = $('password').value;

    await signInWithEmailAndPassword(auth, email, password);
  } catch (error) {
    console.error(error);
    $('authError').textContent = error.message;
  } finally {
    setBusy(button, false);
  }
});

$('logoutBtn')?.addEventListener('click', async () => {
  try {
    await signOut(auth);
  } catch (error) {
    toast(error.message);
  }
});

onAuthStateChanged(auth, async user => {
  if (!user) {
    me = null;
    stopListeners();

    $('authView')?.classList.remove('hidden');
    $('appView')?.classList.add('hidden');
    return;
  }

  if (!ALLOWED_UIDS.includes(user.uid)) {
    await signOut(auth);
    $('authError').textContent = 'This account is not invited to this private space.';
    return;
  }

  me = user;
  roomId = [...ALLOWED_UIDS].sort().join('_');

  $('authView')?.classList.add('hidden');
  $('appView')?.classList.remove('hidden');

  try {
    await ensureProfile();
    await ensureRoom();
    await loadSettings();
    await loadProfile();
    startListeners();
    startPresence();
    showPage('home');
  } catch (error) {
    console.error(error);
    toast('Could not load your private space. Check your Firebase rules.');
  }
});

async function ensureProfile() {
  const reference = userDoc(me.uid);
  const snapshot = await getDoc(reference);

  if (!snapshot.exists()) {
    const emailName = me.email?.split('@')[0] || 'Friend';

    await setDoc(reference, {
      uid: me.uid,
      email: me.email || '',
      displayName: emailName,
      username: emailName.toLowerCase(),
      bio: '',
      photoURL: '',
      createdAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
      online: true
    });
  }

  const profile = await getDoc(reference);
  myProfile = profile.data() || {};
}

async function ensureRoom() {
  const reference = roomDoc();
  const snapshot = await getDoc(reference);

  if (!snapshot.exists()) {
    await setDoc(reference, {
      members: ALLOWED_UIDS,
      createdAt: serverTimestamp()
    });
  }
}

/* -------------------------------------------------------
   PROFILE
------------------------------------------------------- */

async function loadProfile() {
  const snapshot = await getDoc(userDoc(me.uid));
  myProfile = snapshot.data() || {};

  if ($('displayName')) $('displayName').value = myProfile.displayName || '';
  if ($('username')) $('username').value = myProfile.username || '';
  if ($('bio')) $('bio').value = myProfile.bio || '';

  renderMiniProfile();
  renderProfileAvatar();
}

function renderMiniProfile() {
  const container = $('myMiniProfile');
  if (!container) return;

  const name = myProfile.displayName || 'You';
  const photo = myProfile.photoURL || '';

  container.innerHTML = `
    <div class="avatar">
      ${photo
        ? `<img src="${escapeHTML(photo)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`
        : '♡'}
    </div>
    <span>${escapeHTML(name)}</span>
  `;
}

function renderProfileAvatar() {
  const container = $('profileAvatar');
  if (!container) return;

  if (myProfile.photoURL) {
    container.innerHTML = `<img src="${escapeHTML(myProfile.photoURL)}" alt="Profile" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
  } else {
    container.textContent = '♡';
  }
}

$('profileForm')?.addEventListener('submit', async event => {
  event.preventDefault();

  try {
    const displayName = $('displayName').value.trim();
    const username = $('username').value.trim().replace(/^@/, '').toLowerCase();
    const bio = $('bio').value.trim();

    await updateDoc(userDoc(me.uid), {
      displayName,
      username,
      bio
    });

    myProfile = { ...myProfile, displayName, username, bio };

    renderMiniProfile();
    toast('Profile updated ♡');
  } catch (error) {
    console.error(error);
    toast('Could not update profile.');
  }
});

$('profilePhoto')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    toast('Choose an image file.');
    return;
  }

  try {
    const fileRef = ref(storage, `profiles/${me.uid}/${Date.now()}_${file.name}`);
    await uploadBytes(fileRef, file);
    const photoURL = await getDownloadURL(fileRef);

    await updateDoc(userDoc(me.uid), { photoURL });

    myProfile.photoURL = photoURL;
    renderProfileAvatar();
    renderMiniProfile();

    toast('Profile photo updated.');
  } catch (error) {
    console.error(error);
    toast('Photo upload failed. Check Firebase Storage setup.');
  }
});
/* -------------------------------------------------------
   CHAT REALTIME LISTENER
------------------------------------------------------- */

function startListeners() {
  stopListeners();

  const messageQuery = query(
    messagesCollection(),
    orderBy('createdAt', 'asc'),
    limit(300)
  );

  unsubscribeMessages = onSnapshot(messageQuery, snapshot => {
    messages = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    renderMessages();
    updateStats();
    markIncomingDelivered(snapshot.docs);
  }, error => {
    console.error(error);
    toast('Unable to load messages. Check Firestore rules.');
  });

  const noteQuery = query(
    notesCollection(),
    orderBy('createdAt', 'desc'),
    limit(100)
  );

  unsubscribeNotes = onSnapshot(noteQuery, snapshot => {
    notes = snapshot.docs.map(item => ({
      id: item.id,
      ...item.data()
    }));

    archiveExpiredNotes();
    renderNotes();
    updateStats();
    loadSavedItems();
    loadArchivedItems();
  }, error => {
    console.error(error);
  });

  unsubscribeDailyEntries = onSnapshot(
    query(dailyEntriesCollection(), orderBy('dayKey', 'desc'), limit(60)),
    snapshot => {
      dailyEntries = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));
      renderDailyEntries();
    },
    error => console.error('Daily entries listener:', error)
  );

  const otherUid = getOtherUid();

  unsubscribePresence = onSnapshot(userDoc(otherUid), snapshot => {
    const data = snapshot.data() || {};
    const status = $('chatPresence');

    if (status) {
      status.textContent = data.online
        ? '● Online now'
        : `Last seen ${formatTime(data.lastSeen) || 'recently'}`;
    }
  });

  startNoteExpiryCheck();

  unsubscribeTyping = onSnapshot(roomDoc(), snapshot => {
    const data = snapshot.data() || {};
    const typing = data.typing || {};
    const otherTyping = typing[otherUid];

    if ($('typingStatus')) {
      $('typingStatus').textContent = otherTyping ? 'Typing…' : '';
    }
  });
}

function stopListeners() {
  [
    unsubscribeMessages,
    unsubscribeNotes,
    unsubscribeDailyEntries,
    unsubscribePresence,
    unsubscribeTyping
  ].forEach(unsubscribe => {
    if (typeof unsubscribe === 'function') unsubscribe();
  });

  unsubscribeMessages = null;
  unsubscribeNotes = null;
  unsubscribeDailyEntries = null;
  unsubscribePresence = null;
  unsubscribeTyping = null;

  clearInterval(presenceTimer);
  clearInterval(noteExpiryTimer);
  clearTimeout(typingTimer);
}

/* -------------------------------------------------------
   SEND TEXT MESSAGE
------------------------------------------------------- */

$('chatForm')?.addEventListener('submit', async event => {
  event.preventDefault();

  const input = $('messageInput');
  const text = input.value.trim();

  if (!text || !me) return;

  input.value = '';

  try {
    await addDoc(messagesCollection(), {
      text,
      type: 'text',
      senderId: me.uid,
      senderName: myProfile.displayName || 'You',
      createdAt: serverTimestamp(),
      deliveredTo: [],
      seenBy: [],
      reactions: {},
      replyTo: replyTo || null
    });

    replyTo = null;
    $('replyPreview')?.classList.add('hidden');

    await updateTyping(false);
  } catch (error) {
    console.error(error);
    input.value = text;
    toast('Message could not be sent.');
  }
});

/* -------------------------------------------------------
   RENDER MESSAGES
------------------------------------------------------- */

function renderMessages() {
  const container = $('messages');
  if (!container) return;

  const search = $('messageSearch')?.value?.trim().toLowerCase() || '';

  const filtered = messages.filter(message => {
    const text = message.text || '';
    return text.toLowerCase().includes(search);
  });

  if (!filtered.length) {
    container.innerHTML = `
      <div style="text-align:center;padding:60px 15px;color:#a58b9a">
        <div style="font-size:38px">♡</div>
        <p>No messages here yet.</p>
        <small>Start a little conversation.</small>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(message => {
    const mine = message.senderId === me.uid;
    const status = messageStatus(message);
    const time = formatTime(message.createdAt);
    const isPinned = message.pinned === true;

    let content = '';

    if (message.type === 'photo') {
      content = `<img src="${escapeHTML(message.url || '')}" alt="Shared photo">`;
    } else if (message.type === 'voice') {
      content = `<audio controls src="${escapeHTML(message.url || '')}" style="max-width:100%"></audio>`;
    } else {
      content = `<div>${escapeHTML(message.text || '')}</div>`;
    }

    const reactionHTML = Object.entries(message.reactions || {})
      .map(([emoji, users]) => {
        const count = Array.isArray(users) ? users.length : 0;
        return count ? `<span>${escapeHTML(emoji)} ${count}</span>` : '';
      }).join('');

    return `
      <article class="message ${mine ? 'mine' : 'theirs'}" data-message-id="${message.id}">
        ${message.replyTo?.text
          ? `<div class="tiny">↪ ${escapeHTML(message.replyTo.text)}</div>`
          : ''}
        ${content}
        <small>${mine ? 'You' : escapeHTML(message.senderName || 'Friend')} · ${time} ${mine ? status : ''} ${isPinned ? '📌' : ''}</small>
        <div class="message-actions">
          <button data-action="reply" data-id="${message.id}">Reply</button>
          <button data-action="react" data-id="${message.id}">♡ React</button>
          <button data-action="pin" data-id="${message.id}">${isPinned ? 'Unpin' : 'Pin'}</button>
          ${mine ? `<button data-action="edit" data-id="${message.id}">Edit</button>` : ''}
          ${mine ? `<button data-action="delete" data-id="${message.id}">Delete</button>` : ''}
        </div>
        <div class="tiny">${reactionHTML}</div>
      </article>
    `;
  }).join('');

  container.scrollTop = container.scrollHeight;
  renderPinnedMessage();
}

function messageStatus(message) {
  if (message.senderId !== me.uid) return '';

  const otherUid = getOtherUid();

  if (message.seenBy?.includes(otherUid)) return '✓✓ Seen';
  if (message.deliveredTo?.includes(otherUid)) return '✓✓ Delivered';

  return '✓ Sent';
}

$('messageSearch')?.addEventListener('input', renderMessages);

/* -------------------------------------------------------
   MESSAGE ACTIONS
------------------------------------------------------- */

$('messages')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const message = messages.find(item => item.id === button.dataset.id);
  if (!message) return;

  const reference = doc(messagesCollection(), message.id);
  const action = button.dataset.action;

  try {
    if (action === 'reply') {
      replyTo = {
        id: message.id,
        text: message.text || (message.type === 'photo' ? 'Photo' : 'Voice message')
      };

      $('replyPreview').textContent = `Replying to: ${replyTo.text}`;
      $('replyPreview').classList.remove('hidden');
      $('messageInput').focus();
    }

    if (action === 'react') {
      const emoji = prompt('Choose a reaction: ❤️ 🥰 😂 🥹 👍');
      if (!emoji) return;

      const current = message.reactions || {};
      const users = current[emoji] || [];

      const updatedUsers = users.includes(me.uid)
        ? users.filter(uid => uid !== me.uid)
        : [...users, me.uid];

      await updateDoc(reference, {
        [`reactions.${emoji}`]: updatedUsers
      });
    }

    if (action === 'pin') {
      await updateDoc(reference, {
        pinned: !message.pinned
      });
    }

    if (action === 'edit') {
      const updatedText = prompt('Edit your message:', message.text || '');
      if (updatedText === null) return;

      if (!updatedText.trim()) {
        toast('Message cannot be empty.');
        return;
      }

      await updateDoc(reference, {
        text: updatedText.trim(),
        edited: true,
        editedAt: serverTimestamp()
      });
    }

    if (action === 'delete') {
      if (!confirm('Delete this message?')) return;
      await deleteDoc(reference);
    }
  } catch (error) {
    console.error(error);
    toast('Action could not be completed.');
  }
});

function renderPinnedMessage() {
  const pinned = messages.find(message => message.pinned);

  if (!pinned) {
    $('pinnedMessage')?.classList.add('hidden');
    return;
  }

  const element = $('pinnedMessage');
  if (!element) return;

  element.textContent = `📌 Pinned: ${pinned.text || 'Shared media'}`;
  element.classList.remove('hidden');
}

/* -------------------------------------------------------
   DELIVERY AND SEEN STATUS
------------------------------------------------------- */

async function markIncomingDelivered(snapshotDocs) {
  if (!me) return;

  const otherUid = getOtherUid();

  for (const item of snapshotDocs) {
    const data = item.data();

    if (data.senderId === me.uid) continue;
    if (data.deliveredTo?.includes(me.uid)) continue;

    try {
      await updateDoc(item.ref, {
        deliveredTo: arrayUnion(me.uid)
      });
    } catch (error) {
      console.log('Delivery status update skipped:', error);
    }
  }
}

$('messages')?.addEventListener('click', async () => {
  const incoming = messages.filter(message =>
    message.senderId !== me.uid &&
    !message.seenBy?.includes(me.uid)
  );

  for (const message of incoming) {
    try {
      await updateDoc(doc(messagesCollection(), message.id), {
        seenBy: arrayUnion(me.uid)
      });
    } catch (error) {
      console.log(error);
    }
  }
});

/* -------------------------------------------------------
   TYPING STATUS
------------------------------------------------------- */

$('messageInput')?.addEventListener('input', () => {
  updateTyping(true);

  clearTimeout(typingTimer);

  typingTimer = setTimeout(() => {
    updateTyping(false);
  }, 1500);
});

async function updateTyping(status) {
  if (!me || !roomId) return;

  try {
    await updateDoc(roomDoc(), {
      [`typing.${me.uid}`]: status
    });
  } catch (error) {
    console.log(error);
  }
}

/* -------------------------------------------------------
   PHOTO SHARING
------------------------------------------------------- */

$('photoInput')?.addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    toast('Please select an image.');
    return;
  }

  try {
    toast('Uploading photo…');

    const fileRef = ref(
      storage,
      `chat/${roomId}/${Date.now()}_${file.name}`
    );

    await uploadBytes(fileRef, file);
    const url = await getDownloadURL(fileRef);

    await addDoc(messagesCollection(), {
      type: 'photo',
      url,
      senderId: me.uid,
      senderName: myProfile.displayName || 'You',
      createdAt: serverTimestamp(),
      deliveredTo: [],
      seenBy: [],
      reactions: {}
    });

    toast('Photo sent ♡');
  } catch (error) {
    console.error(error);
    toast('Photo upload failed. Check Firebase Storage.');
  }

  event.target.value = '';
});

/* -------------------------------------------------------
   VOICE MESSAGE RECORDING
------------------------------------------------------- */

$('recordVoice')?.addEventListener('click', async () => {
  if (isRecording) {
    mediaRecorder?.stop();
    return;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    toast('Voice recording is not supported in this browser.');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

    audioChunks = [];
    mediaRecorder = new MediaRecorder(stream);

    mediaRecorder.ondataavailable = event => {
      if (event.data.size > 0) audioChunks.push(event.data);
    };

    mediaRecorder.onstop = async () => {
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      stream.getTracks().forEach(track => track.stop());

      try {
        const fileRef = ref(storage, `voice/${roomId}/${Date.now()}.webm`);
        await uploadBytes(fileRef, blob);
        const url = await getDownloadURL(fileRef);

        await addDoc(messagesCollection(), {
          type: 'voice',
          url,
          senderId: me.uid,
          senderName: myProfile.displayName || 'You',
          createdAt: serverTimestamp(),
          deliveredTo: [],
          seenBy: [],
          reactions: {}
        });

        toast('Voice message sent.');
      } catch (error) {
        console.error(error);
        toast('Could not upload voice message.');
      }

      isRecording = false;
      $('recordVoice').textContent = 'Record voice';
    };

    mediaRecorder.start();
    isRecording = true;
    $('recordVoice').textContent = 'Stop recording';
  } catch (error) {
    console.error(error);
    toast('Microphone permission is required.');
  }
});

/* -------------------------------------------------------
   NOTE EXPIRY HELPERS
------------------------------------------------------- */

function getNoteCreatedTime(note) {
  if (note.createdAt?.toMillis) return note.createdAt.toMillis();
  if (note.createdAt?.seconds) return note.createdAt.seconds * 1000;
  return Number(note.createdAt) || 0;
}

function getNoteExpiryTime(note) {
  if (note.expiresAt?.toMillis) return note.expiresAt.toMillis();
  if (note.expiresAt?.seconds) return note.expiresAt.seconds * 1000;
  if (note.expiresAt) return Number(note.expiresAt);

  return getNoteCreatedTime(note) + 24 * 60 * 60 * 1000;
}

function isNoteExpired(note) {
  return getNoteExpiryTime(note) <= Date.now();
}

function startNoteExpiryCheck() {
  clearInterval(noteExpiryTimer);

  archiveExpiredNotes();

  noteExpiryTimer = setInterval(() => {
    archiveExpiredNotes();
    renderNotes();
    loadSavedItems();
    loadArchivedItems();
  }, 60000);
}

async function archiveExpiredNotes() {
  if (!me || !roomId) return;

  for (const note of notes) {
    const savedBy = Array.isArray(note.savedBy) ? note.savedBy : [];
    const archivedBy = Array.isArray(note.archivedBy) ? note.archivedBy : [];

    if (savedBy.length > 0) continue;
    if (archivedBy.length >= ALLOWED_UIDS.length) continue;
    if (!isNoteExpired(note)) continue;

    try {
      await updateDoc(doc(notesCollection(), note.id), {
        archivedBy: arrayUnion(...ALLOWED_UIDS),
        expiredAt: serverTimestamp()
      });
    } catch (error) {
      console.error('Could not archive expired note:', error);
    }
  }
}

/* -------------------------------------------------------
   CREATE NOTES
------------------------------------------------------- */

$('noteForm')?.addEventListener('submit', async event => {
  event.preventDefault();

  const input = $('noteText');
  const text = input.value.trim();

  if (!text) {
    toast('Write something first.');
    return;
  }

  try {
    await addDoc(notesCollection(), {
      text,
      senderId: me.uid,
      senderName: myProfile.displayName || 'You',
      createdAt: serverTimestamp(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      savedBy: [],
      archivedBy: [],
      likes: [],
      comments: []
    });

    input.value = '';
    updateNoteCounter();
    toast('Your note was added ♡');
  } catch (error) {
    console.error(error);
    toast('Could not add your note.');
  }
});

/* -------------------------------------------------------
   RENDER NOTES
------------------------------------------------------- */

function renderNotes() {
  const container = $('notesList');
  if (!container) return;

  const activeNotes = notes.filter(note => {
    const saved = Array.isArray(note.savedBy) && note.savedBy.length > 0;
    const archived = note.archivedBy?.includes(me.uid);

    return saved || (!archived && !isNoteExpired(note));
  });

  if (!activeNotes.length) {
    container.innerHTML = '<p class="muted">No notes yet. Leave a little memory here.</p>';
    return;
  }

  container.innerHTML = activeNotes.map(note => {
    const liked = note.likes?.includes(me.uid);
    const saved = note.savedBy?.includes(me.uid);

    return `
      <article class="note-card">
        <p>${escapeHTML(note.text || '')}</p>
        <small>${escapeHTML(note.senderName || 'Someone')} · ${formatTime(note.createdAt)}</small>
        <div class="note-actions">
          <button data-note-action="like" data-id="${note.id}">${liked ? '♥ Liked' : '♡ Like'}</button>
          <button data-note-action="comment" data-id="${note.id}">Comment</button>
          <button data-note-action="save" data-id="${note.id}">${saved ? 'Unsave' : 'Save'}</button>
          <button data-note-action="archive" data-id="${note.id}">Archive</button>
          ${note.senderId === me.uid ? `<button data-note-action="delete" data-id="${note.id}">Delete</button>` : ''}
        </div>
      </article>
    `;
  }).join('');
}

/* -------------------------------------------------------
   NOTE ACTIONS
------------------------------------------------------- */

$('notesList')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-note-action]');
  if (!button) return;

  const note = notes.find(item => item.id === button.dataset.id);
  if (!note) return;

  const reference = doc(notesCollection(), note.id);
  const action = button.dataset.noteAction;

  try {
    if (action === 'like') {
      const likes = note.likes || [];
      const updated = likes.includes(me.uid)
        ? likes.filter(uid => uid !== me.uid)
        : [...likes, me.uid];

      await updateDoc(reference, { likes: updated });
    }

    if (action === 'comment') {
      const text = prompt('Write a kind comment:');
      if (!text?.trim()) return;

      await updateDoc(reference, {
        comments: arrayUnion({
          uid: me.uid,
          name: myProfile.displayName || 'You',
          text: text.trim(),
          createdAt: new Date().toISOString()
        })
      });
    }

    if (action === 'save') {
      const savedBy = note.savedBy || [];

      await updateDoc(reference, {
        savedBy: savedBy.includes(me.uid)
          ? savedBy.filter(uid => uid !== me.uid)
          : [...savedBy, me.uid]
      });

      toast('Saved memories updated.');
      await archiveExpiredNotes();
      renderNotes();
      loadSavedItems();
      loadArchivedItems();
    }

    if (action === 'archive') {
      if (Array.isArray(note.savedBy) && note.savedBy.length > 0) {
        toast('Saved memories stay in Saved Memories.');
        return;
      }

      await updateDoc(reference, {
        archivedBy: arrayUnion(me.uid)
      });

      toast('Moved to your private archive.');
    }

    if (action === 'delete') {
      if (note.senderId !== me.uid) return;
      if (!confirm('Delete this note?')) return;

      await deleteDoc(reference);
    }
  } catch (error) {
    console.error(error);
    toast('Could not update this note.');
  }
});

/* -------------------------------------------------------
   SAVED AND ARCHIVED NOTES
------------------------------------------------------- */

async function loadSavedItems() {
  const saved = notes.filter(note =>
    Array.isArray(note.savedBy) && note.savedBy.length > 0
  );

  const photos = messages.filter(message =>
    message.type === 'photo' && message.savedBy?.includes(me.uid)
  );

  $('savedNotes').innerHTML = saved.length
    ? saved.map(note => `
      <article class="saved-card">
        <p>${escapeHTML(note.text || '')}</p>
        <small>${formatTime(note.createdAt)}</small>
      </article>
    `).join('')
    : '<p class="muted">No saved notes yet.</p>';

  $('savedPhotos').innerHTML = photos.length
    ? photos.map(photo => `
      <article class="saved-card">
        <img src="${escapeHTML(photo.url)}" alt="Saved photo" style="width:100%;border-radius:12px">
        <small>${formatTime(photo.createdAt)}</small>
      </article>
    `).join('')
    : '<p class="muted">No saved photos yet.</p>';
}

async function loadArchivedItems() {
  const archived = notes.filter(note => {
    const isSaved = Array.isArray(note.savedBy) && note.savedBy.length > 0;
    if (isSaved) return false;

    return note.archivedBy?.includes(me.uid) || isNoteExpired(note);
  });

  $('archivedNotes').innerHTML = archived.length
    ? archived.map(note => `
      <article class="saved-card">
        <p>${escapeHTML(note.text || '')}</p>
        ${isNoteExpired(note)
          ? '<small>Expired after 24 hours</small>'
          : `<button data-restore-note="${note.id}" class="secondary">Restore</button>`}
      </article>
    `).join('')
    : '<p class="muted">Your archive is empty.</p>';
}

$('archivedNotes')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-restore-note]');
  if (!button) return;

  const note = notes.find(item => item.id === button.dataset.restoreNote);
  if (!note) return;

  try {
    await updateDoc(doc(notesCollection(), note.id), {
      archivedBy: (note.archivedBy || []).filter(uid => uid !== me.uid)
    });

    toast('Note restored.');
  } catch (error) {
    toast('Could not restore note.');
  }
});

/* -------------------------------------------------------
   SAVED TABS
------------------------------------------------------- */

document.querySelectorAll('[data-saved-tab]').forEach(button => {
  button.addEventListener('click', () => {
    document.querySelectorAll('[data-saved-tab]').forEach(item => {
      item.classList.toggle('active', item === button);
    });

    const photos = button.dataset.savedTab === 'photos';

    $('savedPhotos').classList.toggle('hidden', !photos);
    $('savedNotes').classList.toggle('hidden', photos);
  });
});

/* -------------------------------------------------------
   SETTINGS
------------------------------------------------------- */

const settingIds = [
  'notifyMessages',
  'notifyVoice',
  'notifyNotes',
  'notifyReactions',
  'hidePreviews',
  'muteNotifications'
];

async function loadSettings() {
  try {
    const snapshot = await getDoc(userDoc(me.uid));
    const data = snapshot.data() || {};
    const settings = data.settings || {};

    settingIds.forEach(id => {
      if ($(id)) $(id).checked = settings[id] ?? $(id).checked;
    });

    const theme = settings.theme || 'rose';
    const wallpaper = settings.wallpaper || 'soft';

    if ($('themeSelect')) $('themeSelect').value = theme;
    if ($('wallpaperSelect')) $('wallpaperSelect').value = wallpaper;

    applyTheme(theme, wallpaper);
  } catch (error) {
    console.error(error);
  }
}

function applyTheme(theme, wallpaper) {
  document.body.dataset.theme = theme;
  document.body.dataset.wallpaper = wallpaper;
}

$('themeSelect')?.addEventListener('change', () => {
  applyTheme($('themeSelect').value, $('wallpaperSelect').value);
});

$('wallpaperSelect')?.addEventListener('change', () => {
  applyTheme($('themeSelect').value, $('wallpaperSelect').value);
});

$('saveSettings')?.addEventListener('click', async () => {
  const settings = {};

  settingIds.forEach(id => {
    settings[id] = $(id).checked;
  });

  settings.theme = $('themeSelect').value;
  settings.wallpaper = $('wallpaperSelect').value;

  try {
    await updateDoc(userDoc(me.uid), { settings });
    applyTheme(settings.theme, settings.wallpaper);
    toast('Settings saved ♡');
  } catch (error) {
    console.error(error);
    toast('Could not save settings.');
  }
});

/* -------------------------------------------------------
   BROWSER NOTIFICATIONS
------------------------------------------------------- */

$('enablePush')?.addEventListener('click', async () => {
  if (!('Notification' in window)) {
    $('pushInfo').textContent = 'Notifications are not supported here.';
    return;
  }

  try {
    const permission = await Notification.requestPermission();

    $('pushInfo').textContent = permission === 'granted'
      ? 'Browser notification permission enabled.'
      : 'Notification permission was not granted.';
  } catch (error) {
    $('pushInfo').textContent = 'Could not request notification permission.';
  }
});

/* -------------------------------------------------------
   ACCOUNT DELETION
------------------------------------------------------- */

$('deleteAccount')?.addEventListener('click', async () => {
  const confirmed = confirm(
    'Are you sure you want to delete your account? This cannot be undone.'
  );

  if (!confirmed) return;

  try {
    await deleteUser(auth.currentUser);
    toast('Account deleted.');
  } catch (error) {
    console.error(error);

    if (error.code === 'auth/requires-recent-login') {
      toast('Please log out and log in again before deleting your account.');
    } else {
      toast('Could not delete account.');
    }
  }
});

/* -------------------------------------------------------
   PRESENCE / ONLINE STATUS
------------------------------------------------------- */

async function updatePresence(online) {
  if (!me) return;

  try {
    await updateDoc(userDoc(me.uid), {
      online,
      lastSeen: serverTimestamp()
    });
  } catch (error) {
    console.log('Presence update skipped:', error);
  }
}

function startPresence() {
  updatePresence(true);

  clearInterval(presenceTimer);

  presenceTimer = setInterval(() => {
    updatePresence(true);
  }, 60000);

  window.addEventListener('beforeunload', () => {
    updatePresence(false);
  });
}

document.addEventListener('visibilitychange', () => {
  if (!me) return;
  updatePresence(!document.hidden);
});

/* -------------------------------------------------------
   STATISTICS
------------------------------------------------------- */

function updateStats() {
  if ($('statMessages')) {
    $('statMessages').textContent = messages.length;
  }

  if ($('statNotes')) {
    $('statNotes').textContent = notes.length;
  }
}

/* -------------------------------------------------------
   NOTE CHARACTER COUNTER
------------------------------------------------------- */

function updateNoteCounter() {
  const textarea = $('noteText');
  const counter = $('noteCounter');

  if (!textarea || !counter) return;

  counter.textContent = `${textarea.value.length} / 300`;
}

$('noteText')?.addEventListener('input', updateNoteCounter);

/* -------------------------------------------------------
   DAILY QUESTION SHUFFLE
------------------------------------------------------- */

const dailyQuestions = [
  "What's one small thing that made you smile today?",
  "What's a memory you wish you could relive?",
  "What's something you're looking forward to?",
  "What's one thing that helps you feel understood?",
  "If today had a soundtrack, what song would it be?",
  "What's a little thing that instantly improves your mood?",
  "What's something new you'd like to try?",
  "What's one thing you're grateful for this week?",
  "What's a place you'd love to visit someday?",
  "What's one thing you wish you had more time for?",
  "What makes a conversation feel comfortable to you?",
  "What's something you learned about yourself recently?"
];

$('shuffleQuestion')?.addEventListener('click', () => {
  const current = $('dailyQuestion')?.textContent;
  const choices = dailyQuestions.filter(question => question !== current);
  const next = choices[Math.floor(Math.random() * choices.length)];

  if ($('dailyQuestion')) {
    $('dailyQuestion').textContent = next;
  }
});

/* -------------------------------------------------------
   CLEANUP
------------------------------------------------------- */

window.addEventListener('pagehide', () => {
  stopListeners();
});