
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";

import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  deleteUser
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

import {
  getFirestore,
  collection,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
  enableIndexedDbPersistence
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

/* =========================================
   FIREBASE CONFIGURATION
========================================= */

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

try {
  enableIndexedDbPersistence(db).catch(() => {});
} catch (error) {
  console.info("Offline cache unavailable:", error);
}

/* =========================================
   PRIVATE TWO-USER ACCESS
========================================= */

const ALLOWED_UIDS = [
  "os4AGCScL5hb0EOf2LrmQ40xFid2",
  "4wNhrRNHBxP7yOqRuTdmAMfdRJo2"
];

const roomId = [...ALLOWED_UIDS].sort().join("_");

let me = null;
let myProfile = {};
let messages = [];
let notes = [];
let dailyEntries = [];
let replyTo = null;
let pinnedMessageId = null;

let unsubscribers = [];
let presenceTimer = null;
let typingTimer = null;
let mediaRecorder = null;
let audioChunks = [];

const $ = id => document.getElementById(id);

const roomRef = () => doc(db, "rooms", roomId);
const userRef = uid => doc(db, "users", uid);

const messagesRef = () =>
  collection(db, "rooms", roomId, "messages");

const notesRef = () =>
  collection(db, "rooms", roomId, "notes");

const daysRef = () =>
  collection(db, "rooms", roomId, "dailyEntries");

/* =========================================
   HELPERS
========================================= */

function toast(message) {
  const element = $("toast");
  if (!element) return;

  element.textContent = message;
  element.classList.add("show");

  clearTimeout(toast.timer);

  toast.timer = setTimeout(() => {
    element.classList.remove("show");
  }, 2800);
}

function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function dateValue(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(value) {
  const date = dateValue(value);
  if (!date) return "";

  return date.toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function getOtherUid() {
  return ALLOWED_UIDS.find(uid => uid !== me?.uid);
}

function setBusy(button, busy, label = "Please wait…") {
  if (!button) return;

  if (busy) {
    button.dataset.originalText = button.textContent;
    button.disabled = true;
    button.textContent = label;
  } else {
    button.disabled = false;
    button.textContent = button.dataset.originalText || button.textContent;
  }
}

/* =========================================
   PAGE NAVIGATION
========================================= */

const pageNames = {
  home: "Home",
  chat: "Our Chat",
  notes: "Our Space",
  saved: "Saved Memories",
  archive: "Archive",
  profile: "Your Profile",
  settings: "Settings"
};

function showPage(page) {
  const pageKey = page === "notes" ? "space" : page;

  const target = document.querySelector(
    `[data-page-content="${pageKey}"]`
  );

  if (!target) {
    toast("This section is not available.");
    return;
  }

  document.querySelectorAll("[data-page-content]").forEach(section => {
    section.classList.add("hidden");
    section.classList.remove("active");
  });

  target.classList.remove("hidden");
  target.classList.add("active");

  document.querySelectorAll("#nav [data-page]").forEach(button => {
    const key = button.dataset.page === "notes"
      ? "space"
      : button.dataset.page;

    button.classList.toggle("active", key === pageKey);
  });

  if ($("pageHeading")) {
    $("pageHeading").textContent = pageNames[page] || page;
  }

  if (page === "saved") loadSavedItems();
  if (page === "archive") loadArchivedItems();
}

document.addEventListener("click", event => {
  const button = event.target.closest("[data-page]");
  if (!button) return;

  showPage(button.dataset.page);
});

/* =========================================
   LOGIN — FIXED
========================================= */

const loginForm = $("loginForm");

if (loginForm) {
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();

    const emailInput = $("email");
    const passwordInput = $("password");
    const errorBox = $("authError");
    const button = loginForm.querySelector('button[type="submit"]');

    if (!emailInput || !passwordInput) {
      if (errorBox) errorBox.textContent = "Login fields are missing.";
      return;
    }

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !password) {
      if (errorBox) errorBox.textContent = "Enter your email and password.";
      return;
    }

    if (errorBox) errorBox.textContent = "";

    setBusy(button, true, "Logging in…");

    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (error) {
      console.error("Login error:", error);

      const messages = {
        "auth/invalid-email": "Please enter a valid email address.",
        "auth/invalid-credential": "Email or password is incorrect.",
        "auth/user-not-found": "This account was not found.",
        "auth/wrong-password": "Incorrect password.",
        "auth/too-many-requests": "Too many attempts. Try again later.",
        "auth/network-request-failed": "Check your internet connection."
      };

      if (errorBox) {
        errorBox.textContent =
          messages[error.code] || error.message || "Login failed.";
      }
    } finally {
      setBusy(button, false);
    }
  });
}

/* =========================================
   LOGOUT
========================================= */

$("logoutBtn")?.addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    toast(error.message);
  }
});

/* =========================================
   AUTH STATE
========================================= */

onAuthStateChanged(auth, async user => {
  if (!user) {
    me = null;
    stopListeners();

    $("authView")?.classList.remove("hidden");
    $("appView")?.classList.add("hidden");

    return;
  }

  if (!ALLOWED_UIDS.includes(user.uid)) {
    await signOut(auth);

    if ($("authError")) {
      $("authError").textContent =
        "This account is not invited to this private space.";
    }

    return;
  }

  me = user;

  $("authView")?.classList.add("hidden");
  $("appView")?.classList.remove("hidden");

  try {
    await ensureProfile();
    await ensureRoom();
    await loadProfile();
    await loadSettings();

    startListeners();
    startPresence();
    showPage("home");

  } catch (error) {
    console.error("App loading error:", error);
    toast("Could not load your space. Check Firebase rules.");
  }
});

/* =========================================
   PROFILE SETUP
========================================= */

async function ensureProfile() {
  const reference = userRef(me.uid);
  const snapshot = await getDoc(reference);

  if (!snapshot.exists()) {
    const name = me.email?.split("@")[0] || "Friend";

    await setDoc(reference, {
      uid: me.uid,
      email: me.email || "",
      displayName: name,
      username: name.toLowerCase(),
      bio: "",
      createdAt: serverTimestamp(),
      online: true,
      lastSeen: serverTimestamp()
    });
  }

  const updated = await getDoc(reference);
  myProfile = updated.data() || {};
}

async function ensureRoom() {
  const snapshot = await getDoc(roomRef());

  if (!snapshot.exists()) {
    await setDoc(roomRef(), {
      members: ALLOWED_UIDS,
      createdAt: serverTimestamp()
    });
  }
}

async function loadProfile() {
  const snapshot = await getDoc(userRef(me.uid));
  myProfile = snapshot.data() || {};

  if ($("displayName")) {
    $("displayName").value = myProfile.displayName || "";
  }

  if ($("username")) {
    $("username").value = myProfile.username || "";
  }

  if ($("profileBio")) {
    $("profileBio").value = myProfile.bio || "";
  }

  if ($("profileName")) {
    $("profileName").textContent = myProfile.displayName || "Your Profile";
  }

  if ($("profileEmail")) {
    $("profileEmail").textContent = me.email || "";
  }

  renderMiniProfile();

  if ($("profileAvatar")) {
    $("profileAvatar").textContent = "♡";
  }
}

function renderMiniProfile() {
  const element = $("myMiniProfile");
  if (!element) return;

  element.innerHTML = `
    <span class="mini-avatar">♡</span>
    <span>${escapeHTML(myProfile.displayName || "You")}</span>
  `;
}

$("profileForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  try {
    const displayName = $("displayName").value.trim();
    const username = $("username").value.trim().replace(/^@/, "").toLowerCase();
    const bio = $("profileBio").value.trim();

    await updateDoc(userRef(me.uid), {
      displayName,
      username,
      bio
    });

    myProfile = { ...myProfile, displayName, username, bio };

    renderMiniProfile();

    if ($("profileName")) {
      $("profileName").textContent = displayName || "Your Profile";
    }

    toast("Profile updated ♡");

  } catch (error) {
    console.error(error);
    toast("Could not update profile.");
  }
});

/* =========================================
   REALTIME LISTENERS
========================================= */

function startListeners() {
  stopListeners();

  const messageQuery = query(
    messagesRef(),
    orderBy("createdAt", "asc"),
    limit(300)
  );

  unsubscribers.push(
    onSnapshot(messageQuery, snapshot => {
      messages = snapshot.docs.map(item => ({
        id: item.id,
        ...item.data()
      }));

      renderMessages();
      updateStats();
      loadSavedItems();
      markMessagesDelivered(snapshot.docs);

    }, error => {
      console.error("Messages:", error);
      toast("Unable to load messages. Check Firestore rules.");
    })
  );

  const noteQuery = query(
    notesRef(),
    orderBy("createdAt", "desc"),
    limit(100)
  );

  unsubscribers.push(
    onSnapshot(noteQuery, snapshot => {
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
      console.error("Notes:", error);
    })
  );

  unsubscribers.push(
    onSnapshot(
      query(daysRef(), orderBy("dayKey", "desc"), limit(60)),
      snapshot => {
        dailyEntries = snapshot.docs.map(item => ({
          id: item.id,
          ...item.data()
        }));

        renderDailyEntries();
      },
      error => console.error("Daily entries:", error)
    )
  );

  const otherUid = getOtherUid();

  unsubscribers.push(
    onSnapshot(userRef(otherUid), snapshot => {
      const data = snapshot.data() || {};

      if ($("chatPresence")) {
        $("chatPresence").textContent = data.online
          ? "● Online now"
          : `Last seen ${formatTime(data.lastSeen) || "recently"}`;
      }
    })
  );

  unsubscribers.push(
    onSnapshot(roomRef(), snapshot => {
      const data = snapshot.data() || {};
      const otherTyping = data.typing?.[otherUid];

      if ($("typingStatus")) {
        $("typingStatus").textContent = otherTyping ? "Typing…" : "";
      }
    })
  );
}

function stopListeners() {
  unsubscribers.forEach(unsubscribe => {
    if (typeof unsubscribe === "function") unsubscribe();
  });

  unsubscribers = [];

  clearInterval(presenceTimer);
  clearTimeout(typingTimer);
}

/* =========================================
   PRESENCE
========================================= */

async function updatePresence(online) {
  if (!me) return;

  try {
    await updateDoc(userRef(me.uid), {
      online,
      lastSeen: serverTimestamp()
    });
  } catch (error) {
    console.info("Presence update:", error);
  }
}

function startPresence() {
  updatePresence(true);

  clearInterval(presenceTimer);

  presenceTimer = setInterval(() => {
    updatePresence(true);
  }, 45000);

  window.addEventListener("beforeunload", () => {
    updatePresence(false);
  });
}

/* =========================================
   CHAT — SEND MESSAGE
========================================= */

$("messageForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const input = $("messageInput");
  const text = input?.value.trim();

  if (!text || !me) return;

  input.value = "";

  try {
    await addDoc(messagesRef(), {
      text,
      type: "text",
      senderId: me.uid,
      senderName: myProfile.displayName || "You",
      createdAt: serverTimestamp(),
      deliveredTo: [],
      seenBy: [],
      reactions: {},
      replyTo
    });

    replyTo = null;
    $("replyPreview")?.classList.add("hidden");

    await updateTyping(false);

  } catch (error) {
    console.error(error);
    input.value = text;
    toast("Message could not be sent.");
  }
});

/* =========================================
   CHAT — RENDER MESSAGES
========================================= */

function renderMessages() {
  const container = $("chatMessages");
  if (!container) return;

  const search = $("chatSearch")?.value.trim().toLowerCase() || "";

  const filtered = messages.filter(message =>
    (message.text || "").toLowerCase().includes(search)
  );

  if (!filtered.length) {
    container.innerHTML = `
      <div class="chat-empty">
        <span>♡</span>
        <h3>Your conversation starts here</h3>
        <p>Send a little message.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(message => {
    const mine = message.senderId === me.uid;

    const reactionHTML = Object.entries(message.reactions || {})
      .map(([emoji, users]) => {
        const count = Array.isArray(users) ? users.length : 0;
        return count
          ? `<span>${escapeHTML(emoji)} ${count}</span>`
          : "";
      })
      .join("");

    let content = "";

    if (message.type === "photo") {
      content = `
        <img src="${escapeHTML(message.url || "")}"
             alt="Shared photo"
             style="max-width:100%;border-radius:12px">
      `;
    } else if (message.type === "voice") {
      content = `
        <audio controls src="${escapeHTML(message.url || "")}"></audio>
      `;
    } else {
      content = `<div class="message-content">${escapeHTML(message.text || "")}</div>`;
    }

    const status = mine ? messageStatus(message) : "";

    return `
      <article class="message ${mine ? "mine" : "theirs"}"
               data-message-id="${message.id}">

        ${message.replyTo?.text
          ? `<div class="message-reply">↪ ${escapeHTML(message.replyTo.text)}</div>`
          : ""}

        ${content}

        <small class="message-time">
          ${mine ? "You" : escapeHTML(message.senderName || "Friend")}
          · ${formatTime(message.createdAt)}
        </small>

        ${mine ? `<small class="message-status">${status}</small>` : ""}

        ${message.pinned ? "<span> 📌</span>" : ""}

        <div class="message-actions">
          <button data-action="reply" data-id="${message.id}">Reply</button>
          <button data-action="react" data-id="${message.id}">♡ React</button>
          <button data-action="pin" data-id="${message.id}">
            ${message.pinned ? "Unpin" : "Pin"}
          </button>
          ${mine ? `<button data-action="edit" data-id="${message.id}">Edit</button>` : ""}
          ${mine ? `<button data-action="delete" data-id="${message.id}">Delete</button>` : ""}
        </div>

        <div class="message-reactions">${reactionHTML}</div>
      </article>
    `;
  }).join("");

  container.scrollTop = container.scrollHeight;
  renderPinnedMessage();
}

function messageStatus(message) {
  const otherUid = getOtherUid();

  if (message.seenBy?.includes(otherUid)) return "✓✓ Seen";
  if (message.deliveredTo?.includes(otherUid)) return "✓✓ Delivered";

  return "✓ Sent";
}

$("chatSearch")?.addEventListener("input", renderMessages);

/* =========================================
   MESSAGE ACTIONS
========================================= */

$("chatMessages")?.addEventListener("click", async event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const message = messages.find(item => item.id === button.dataset.id);
  if (!message) return;

  const reference = doc(messagesRef(), message.id);
  const action = button.dataset.action;

  try {
    if (action === "reply") {
      replyTo = {
        id: message.id,
        text: message.text || "Shared media"
      };

      if ($("replyText")) {
        $("replyText").textContent = replyTo.text;
      }

      $("replyPreview")?.classList.remove("hidden");
      $("messageInput")?.focus();
    }

    if (action === "react") {
      const emoji = prompt("Choose a reaction: ❤️ 🥰 😂 🥹 👍");
      if (!emoji) return;

      const users = message.reactions?.[emoji] || [];

      const updated = users.includes(me.uid)
        ? users.filter(uid => uid !== me.uid)
        : [...users, me.uid];

      await updateDoc(reference, {
        [`reactions.${emoji}`]: updated
      });
    }

    if (action === "pin") {
      await updateDoc(reference, {
        pinned: !message.pinned
      });

      toast(message.pinned ? "Message unpinned." : "Message pinned.");
    }

    if (action === "edit" && message.senderId === me.uid) {
      const updatedText = prompt("Edit your message:", message.text || "");

      if (updatedText === null || !updatedText.trim()) return;

      await updateDoc(reference, {
        text: updatedText.trim(),
        edited: true,
        editedAt: serverTimestamp()
      });
    }

    if (action === "delete" && message.senderId === me.uid) {
      if (!confirm("Delete this message?")) return;

      await deleteDoc(reference);
      toast("Message deleted.");
    }

  } catch (error) {
    console.error(error);
    toast("Action could not be completed.");
  }
});

function renderPinnedMessage() {
  const pinned = messages.find(message => message.pinned);

  if ($("pinnedMessage")) {
    $("pinnedMessage").classList.toggle("hidden", !pinned);
  }

  if ($("pinnedText")) {
    $("pinnedText").textContent = pinned?.text || "";
  }
}

$("cancelReplyBtn")?.addEventListener("click", () => {
  replyTo = null;
  $("replyPreview")?.classList.add("hidden");
});

/* =========================================
   DELIVERED / SEEN
========================================= */

async function markMessagesDelivered(documents) {
  if (!me) return;

  const otherUid = getOtherUid();

  for (const item of documents) {
    const data = item.data();

    if (data.senderId !== me.uid &&
        !data.deliveredTo?.includes(me.uid)) {
      try {
        await updateDoc(doc(messagesRef(), item.id), {
          deliveredTo: arrayUnion(me.uid)
        });
      } catch (error) {
        console.info(error);
      }
    }

    if (data.senderId !== me.uid &&
        !data.seenBy?.includes(me.uid)) {
      try {
        await updateDoc(doc(messagesRef(), item.id), {
          seenBy: arrayUnion(me.uid)
        });
      } catch (error) {
        console.info(error);
      }
    }
  }
}

/* =========================================
   TYPING INDICATOR
========================================= */

async function updateTyping(typing) {
  if (!me) return;

  try {
    await updateDoc(roomRef(), {
      [`typing.${me.uid}`]: typing
    });
  } catch (error) {
    console.info("Typing status:", error);
  }
}

$("messageInput")?.addEventListener("input", () => {
  updateTyping(true);

  clearTimeout(typingTimer);

  typingTimer = setTimeout(() => {
    updateTyping(false);
  }, 1800);
});

/* =========================================
   CLEAR CHAT VIEW
========================================= */

$("clearChatBtn")?.addEventListener("click", () => {
  if (!confirm("Clear the chat view? This does not delete messages.")) return;

  if ($("chatSearch")) $("chatSearch").value = "";
  renderMessages();
});

/* =========================================
   EMOJI PICKER
========================================= */

$("emojiBtn")?.addEventListener("click", () => {
  $("emojiTray")?.classList.toggle("hidden");
});

$("closeEmojiBtn")?.addEventListener("click", () => {
  $("emojiTray")?.classList.add("hidden");
});

document.querySelectorAll(".emoji-option").forEach(button => {
  button.addEventListener("click", () => {
    const input = $("messageInput");
    if (!input) return;

    input.value += button.textContent.trim();
    input.focus();
  });
});

/* =========================================
   NOTES
========================================= */

$("noteForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const input = $("noteInput");
  const text = input?.value.trim();

  if (!text || !me) return;

  try {
    await addDoc(notesRef(), {
      text,
      senderId: me.uid,
      senderName: myProfile.displayName || "You",
      createdAt: serverTimestamp(),
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      likes: [],
      comments: [],
      savedBy: [],
      archivedBy: []
    });

    input.value = "";
    updateNoteCounter();
    toast("Your note has been shared 💗");

  } catch (error) {
    console.error(error);
    toast("Could not save note.");
  }
});

function renderNotes() {
  const container = $("notesList");
  if (!container) return;

  const visible = notes.filter(note =>
    !note.archivedBy?.includes(me.uid) &&
    (!note.expiresAt || note.expiresAt > Date.now())
  );

  if (!visible.length) {
    container.innerHTML = `
      <p class="empty-message">No notes yet. Leave a little note 💗</p>
    `;
    return;
  }

  container.innerHTML = visible.map(note => {
    const mine = note.senderId === me.uid;
    const liked = note.likes?.includes(me.uid);
    const saved = note.savedBy?.includes(me.uid);

    return `
      <article class="note-card">
        <small>${escapeHTML(note.senderName || "Friend")} · ${formatTime(note.createdAt)}</small>
        <p>${escapeHTML(note.text || "")}</p>

        <div class="note-actions">
          <button data-note-action="like" data-id="${note.id}">
            ${liked ? "♥ Liked" : "♡ Like"} (${note.likes?.length || 0})
          </button>

          <button data-note-action="save" data-id="${note.id}">
            ${saved ? "Saved ✓" : "Save"}
          </button>

          <button data-note-action="archive" data-id="${note.id}">
            Archive
          </button>

          ${mine ? `<button data-note-action="delete" data-id="${note.id}">Delete</button>` : ""}
        </div>
      </article>
    `;
  }).join("");
}

$("notesList")?.addEventListener("click", async event => {
  const button = event.target.closest("[data-note-action]");
  if (!button) return;

  const note = notes.find(item => item.id === button.dataset.id);
  if (!note) return;

  const reference = doc(notesRef(), note.id);
  const action = button.dataset.noteAction;

  try {
    if (action === "like") {
      const liked = note.likes?.includes(me.uid);

      await updateDoc(reference, {
        likes: liked
          ? arrayRemove(me.uid)
          : arrayUnion(me.uid)
      });
    }

    if (action === "save") {
      const saved = note.savedBy?.includes(me.uid);

      await updateDoc(reference, {
        savedBy: saved
          ? arrayRemove(me.uid)
          : arrayUnion(me.uid)
      });
    }

    if (action === "archive") {
      await updateDoc(reference, {
        archivedBy: arrayUnion(me.uid)
      });

      toast("Added to archive.");
    }

    if (action === "delete" && note.senderId === me.uid) {
      if (!confirm("Delete this note?")) return;
      await deleteDoc(reference);
      toast("Note deleted.");
    }

  } catch (error) {
    console.error(error);
    toast("Could not update note.");
  }
});

/* =========================================
   NOTE COUNTER
========================================= */

function updateNoteCounter() {
  if ($("noteCharCount")) {
    $("noteCharCount").textContent =
      $("noteInput")?.value.length || 0;
  }
}

$("noteInput")?.addEventListener("input", updateNoteCounter);

/* =========================================
   EXPIRED NOTES
========================================= */

async function archiveExpiredNotes() {
  if (!me) return;

  for (const note of notes) {
    if (
      note.expiresAt &&
      note.expiresAt <= Date.now() &&
      !note.archivedBy?.includes(me.uid)
    ) {
      try {
        await updateDoc(doc(notesRef(), note.id), {
          archivedBy: arrayUnion(me.uid)
        });
      } catch (error) {
        console.info(error);
      }
    }
  }
}

/* =========================================
   SAVED MEMORIES
========================================= */

function loadSavedItems() {
  const savedNotes = notes.filter(note =>
    note.savedBy?.includes(me?.uid)
  );

  const notesContainer = $("savedNotesList");

  if (notesContainer) {
    notesContainer.innerHTML = savedNotes.length
      ? savedNotes.map(note => `
          <article class="saved-item">
            <small>${escapeHTML(note.senderName || "Friend")}</small>
            <p>${escapeHTML(note.text || "")}</p>
            <small>${formatTime(note.createdAt)}</small>
          </article>
        `).join("")
      : `<p class="empty-message">No saved notes yet.</p>`;
  }

  const photosContainer = $("savedPhotosList");

  if (photosContainer) {
    const photos = messages.filter(message =>
      message.type === "photo" &&
      message.savedBy?.includes(me?.uid)
    );

    photosContainer.innerHTML = photos.length
      ? photos.map(photo => `
          <div class="saved-item">
            <img src="${escapeHTML(photo.url || "")}"
                 alt="Saved photo"
                 style="width:100%;border-radius:12px">
          </div>
        `).join("")
      : `<p class="empty-message">No saved photos yet.</p>`;
  }
}

/* =========================================
   ARCHIVE
========================================= */

function loadArchivedItems() {
  const container = $("archiveList");
  if (!container) return;

  const archived = notes.filter(note =>
    note.archivedBy?.includes(me?.uid)
  );

  if (!archived.length) {
    container.innerHTML = `
      <p class="empty-message">Nothing in the archive yet.</p>
    `;
    return;
  }

  container.innerHTML = archived.map(note => `
    <article class="archive-item">
      <small>${escapeHTML(note.senderName || "Friend")}</small>
      <p>${escapeHTML(note.text || "")}</p>
      <small>${formatTime(note.createdAt)}</small>
    </article>
  `).join("");
}

/* =========================================
   SAVED TABS
========================================= */

document.querySelectorAll("[data-tab]").forEach(button => {
  button.addEventListener("click", () => {
    const tab = button.dataset.tab;

    document.querySelectorAll("[data-tab]").forEach(item => {
      item.classList.toggle("active", item === button);
    });

    document.querySelectorAll(".tab-content").forEach(item => {
      item.classList.toggle("active", item.id === tab);
    });
  });
});

/* =========================================
   OUR DAY
========================================= */

$("dayForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const mood = $("dayMood")?.value || "";
  const highlight = $("dayHighlight")?.value.trim() || "";
  const message = $("dayMessage")?.value.trim() || "";

  if (!mood) {
    toast("Choose your mood first.");
    return;
  }

  const today = new Date().toISOString().slice(0, 10);

  try {
    await addDoc(daysRef(), {
      dayKey: today,
      mood,
      highlight,
      message,
      senderId: me.uid,
      senderName: myProfile.displayName || "You",
      createdAt: serverTimestamp()
    });

    $("dayForm").reset();
    toast("Today's memory saved ☀️");

  } catch (error) {
    console.error(error);
    toast("Could not save today's memory.");
  }
});

function renderDailyEntries() {
  const container = $("dayEntries");
  if (!container) return;

  if (!dailyEntries.length) {
    container.innerHTML = `
      <p class="empty-message">Your daily memories will appear here.</p>
    `;
    return;
  }

  container.innerHTML = dailyEntries.map(entry => `
    <article class="entry-card">
      <small>${escapeHTML(entry.dayKey || "")} · ${escapeHTML(entry.senderName || "")}</small>
      <h4>${escapeHTML(entry.mood || "")}</h4>
      <p>${escapeHTML(entry.highlight || "")}</p>
      <p>${escapeHTML(entry.message || "")}</p>
    </article>
  `).join("");
}

/* =========================================
   HOME STATISTICS
========================================= */

function updateStats() {
  if ($("messageCount")) {
    $("messageCount").textContent = messages.length;
  }

  if ($("noteCount")) {
    $("noteCount").textContent = notes.length;
  }
}

/* =========================================
   THEME PREVIEW
========================================= */

document.querySelectorAll("[data-theme-choice]").forEach(button => {
  button.addEventListener("click", () => {
    const theme = button.dataset.themeChoice;

    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;

    if ($("themeSelect")) {
      $("themeSelect").value = theme;
    }

    document.querySelectorAll("[data-theme-choice]").forEach(item => {
      item.classList.toggle("selected", item === button);
    });
  });
});

/* =========================================
   SETTINGS
========================================= */


/* =========================================
   SETTINGS — FIXED SAVE + LOAD
========================================= */

const settingIds = [
  "messageNotifications",
  "noteNotifications",
  "dailyNotifications"
];

function applyTheme(theme, wallpaper) {
  document.body.dataset.theme = theme;
  document.documentElement.dataset.theme = theme;
  document.body.dataset.wallpaper = wallpaper;
}

async function loadSettings() {
  if (!me) return;

  try {
    const snapshot = await getDoc(userRef(me.uid));
    const data = snapshot.data() || {};
    const settings = data.settings || {};

    settingIds.forEach(id => {
      const control = $(id);
      if (control) {
        control.checked = settings[id] ?? control.checked;
      }
    });

    const theme = settings.theme || "rose";
    const wallpaper = settings.wallpaper || "soft";

    if ($("themeSelect")) $("themeSelect").value = theme;
    if ($("wallpaperSelect")) $("wallpaperSelect").value = wallpaper;

    applyTheme(theme, wallpaper);

    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      button.classList.toggle(
        "selected",
        button.dataset.themeChoice === theme
      );
    });

  } catch (error) {
    console.error("Settings load error:", error);
    toast("Could not load settings.");
  }
}

/* Theme preview */

document.querySelectorAll("[data-theme-choice]").forEach(button => {
  button.addEventListener("click", () => {
    const theme = button.dataset.themeChoice;

    if ($("themeSelect")) {
      $("themeSelect").value = theme;
    }

    applyTheme(
      theme,
      $("wallpaperSelect")?.value || "soft"
    );

    document.querySelectorAll("[data-theme-choice]").forEach(item => {
      item.classList.toggle("selected", item === button);
    });
  });
});

/* Wallpaper preview */

$("wallpaperSelect")?.addEventListener("change", () => {
  applyTheme(
    $("themeSelect")?.value || "rose",
    $("wallpaperSelect").value
  );
});

/* Save settings */

$("saveSettingsBtn")?.addEventListener("click", async () => {
  if (!me) {
    toast("Please log in first.");
    return;
  }

  const button = $("saveSettingsBtn");
  setBusy(button, true, "Saving…");

  const settings = {
    theme: $("themeSelect")?.value || "rose",
    wallpaper: $("wallpaperSelect")?.value || "soft",
    messageNotifications: $("messageNotifications")?.checked ?? true,
    noteNotifications: $("noteNotifications")?.checked ?? true,
    dailyNotifications: $("dailyNotifications")?.checked ?? false,
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(
      userRef(me.uid),
      { settings },
      { merge: true }
    );

    applyTheme(settings.theme, settings.wallpaper);

    if ($("settingsMessage")) {
      $("settingsMessage").textContent = "Settings saved successfully ♡";
    }

    toast("Settings saved successfully 💗");

  } catch (error) {
    console.error("Settings save error:", error);

    if ($("settingsMessage")) {
      $("settingsMessage").textContent =
        "Save failed: " + error.message;
    }

    toast("Settings could not be saved. Check Firebase Rules.");

  } finally {
    setBusy(button, false);
  }
});


/* =========================================
   BROWSER NOTIFICATIONS
========================================= */

$("enableNotificationsBtn")?.addEventListener("click", async () => {
  if (!("Notification" in window)) {
    toast("Browser notifications are not supported here.");
    return;
  }

  try {
    const permission = await Notification.requestPermission();

    if (permission === "granted") {
      toast("Browser notifications enabled.");
    } else {
      toast("Notification permission was not granted.");
    }
  } catch (error) {
    toast("Could not enable notifications.");
  }
});

/* =========================================
   ACCOUNT DELETION
========================================= */

$("deleteAccountBtn")?.addEventListener("click", async () => {
  if (!auth.currentUser) return;

  const confirmed = confirm(
    "Are you sure you want to delete your account? This action cannot be undone."
  );

  if (!confirmed) return;

  try {
    await deleteUser(auth.currentUser);
    toast("Account deleted.");

  } catch (error) {
    console.error(error);

    if (error.code === "auth/requires-recent-login") {
      toast("Please log out and log in again before deleting your account.");
    } else {
      toast(error.message || "Could not delete account.");
    }
  }
});

/* =========================================
   INITIAL UI
========================================= */

updateNoteCounter();

console.info("Only Us app initialized successfully ♡");
