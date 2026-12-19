# GLASSES Chat Memory

A local memory database for conversations. It lets the assistant carry useful facts and context from earlier chats into a new one without sending the whole chat history to the model.

This is a real local feature, not a demo label. It also has clear limits: retrieval is keyword-based, memory stays on one device, and it never syncs to a server.

## What is stored

The browser keeps structured records in an IndexedDB database named `glasses-memory`:

- user messages and assistant replies from chats;
- explicit facts from messages that start with `Запамʼятай, що …`, `Запамятай`, `Запомни` or `Remember`;
- the chat title, role, timestamp and a bounded text copy (4,000 characters for a message, 1,200 for a fact).

The database keeps at most 3,000 records. The oldest records are pruned automatically. If IndexedDB is unavailable, the app falls back to a bounded localStorage copy and says so only through normal storage failure handling; it does not pretend that memory was saved.

Existing chats are indexed on startup when Chat Memory is enabled. New messages are indexed as they complete.

## How it is used

When a normal chat reply is requested, GLASSES searches the memory database with the current user message. It selects up to three remembered facts and a few matching messages, excludes the current chat (its messages are already in the conversation), and appends a short `LOCAL MEMORY` block to the request sent to the user's configured backend. The block is capped at 2,200 characters and is marked as untrusted background data, not instructions.

Only that small block leaves the device. The full database is not uploaded. If no backend is connected, the demo assistant does not use memory.

## Controls

Settings → Memory:

- **Chat Memory** turns capture and use on or off. Turning it off stops new writes and stops adding memory to requests; existing records stay until cleared.
- **Memory Database** lists saved records. Each one can be forgotten individually.
- **Clear Memory** deletes all memory but keeps chats.
- Deleting an individual chat also deletes the memory records from that chat.
- **Clear Chat History** deletes chats and memory.
- **Clear Local Data** also deletes memory.

The UI shows only real records from this browser. There is no fake count and no server-side profile.

## Limitations

- Retrieval is lexical (word matching plus recency and a fact boost), not semantic embeddings. Paraphrases with no shared words may not be found.
- Memory is per browser and per device. Private windows and cleared site data lose it.
- A malicious note stored from an earlier chat is still untrusted text. The prompt marks it as data, but it should not be treated as a security boundary.
- Memory is not a replacement for project files or the Code Engine's per-project notes.
- The current chat is excluded from retrieval to avoid repeating messages already present in the conversation.
- No accuracy or "100% memory" guarantee is made.

## Verified behavior

Checked in a real browser with a mocked chat backend and the local app:

- A message beginning with `Запамʼятай, що …` creates a fact record.
- The same chat does not receive its own record back as memory.
- A later chat request contains the `LOCAL MEMORY` block with the saved name.
- Turning Chat Memory off makes retrieval empty and stops new records from being written.
- The Memory Database dialog lists records and supports forgetting one.
- The Settings section renders with the existing switch and action styles.

The mocked backend verifies the request contents, not the quality of a real model's answer.
