# Airwave

Send text between two phones using only a speaker and a microphone. No internet, no Bluetooth, no account.

**Try it: [airwave-nine.vercel.app](https://airwave-nine.vercel.app)**

| Listening | Sending |
|---|---|
| <img src="docs/listening.png" width="260" alt="Blue screen showing a received message"> | <img src="docs/sending.png" width="260" alt="Yellow screen while a message is playing"> |

**Contents:** [Use it](#use-it) · [How it works](#how-it-works) · [The three modes](#the-three-modes) · [The shared password](#the-shared-password) · [Message format](#message-format) · [Offline](#how-it-works-offline) · [Test results](#test-results) · [Limits](#limits) · [Code](#code) · [Run it](#run-it) · [Glossary](#glossary)

## Use it

1. Open the link once on both phones, with internet. Wait for **Saved, works offline**.
2. Switch on airplane mode if you like. Nothing below needs a network.
3. On one phone, tap **Start listening** and allow the microphone.
4. On the other, turn the media volume all the way up, type a message and tap **Send with sound**.

To keep a message private, type the same **shared password** on both phones before sending.

Only one phone? Tap **Send it through a simulated room**. The message goes through imaginary echoes and noise, then into the real decoder.

## How it works

Airwave plays 128 tones at the same time. Each tone carries a small piece of the message. The technique is called OFDM, and Wi-Fi, 4G and 5G use it with radio waves.

```mermaid
flowchart TB
  subgraph S[Sending phone]
    direction LR
    A[Text] --> B[Add a checksum] --> C[Add error correction] --> D[Shuffle the bits] --> E[Put bits on tones]
  end
  subgraph R[Listening phone]
    direction LR
    F[Find the chirp] --> G[Measure the room] --> H[Read the tones] --> I[Repair the bits] --> J{Checksum OK?}
    J -->|yes| K[Show the text]
    J -->|no| L[Report damage]
  end
  S -->|speaker, air, microphone| R
```

This is the word "hello", drawn from the real output of the modem. Time runs left to right, pitch runs bottom to top, and yellow is loud.

![Spectrogram of the word hello: a falling chirp, then training, header and message symbols](docs/burst.svg)

### 1. Text becomes bits

The text is stored as UTF-8, so every language and emoji works. "hello" is 5 bytes. A 4-byte checksum (CRC-32) is added, which lets the other phone prove that the message arrived intact.

### 2. Backup information is added

A convolutional code turns every bit into two. Each output bit depends on the current input bit and the six before it, so the information is smeared over its neighbours. When some bits are lost, the rest are enough to work them out.

Then the bits are shuffled across the whole message. A door slam ruins many bits at one moment. After unshuffling, those errors are scattered, and scattered errors are easy to repair.

```mermaid
flowchart LR
  A["hello + checksum<br/>72 bits"] --> B["+ 6 closing bits<br/>78 bits"] --> C["Error correction × 2<br/>156 bits"] --> D["Repeat to fill 4 symbols<br/>192 slots"] --> E["Each slot on 2 tones<br/>384 tones"]
```

### 3. Bits become tones

The 128 tones sit 46.875 Hz apart, from 1.5 to 7.45 kHz. This range suits small phone speakers. In Steady and Far mode, 96 tones carry data and 32 are pilots, whose value both phones already know.

A tone carries its bit in its phase, meaning where the wave starts:

![Bit 0 is a normal wave, bit 1 is the same wave upside down, and the receiver sees two clusters of dots](docs/phase.svg)

Quick mode uses four starting positions instead of two, so each tone carries 2 bits.

If many tones peak together, the sound spikes and the speaker distorts. To avoid that, every tone gets a pseudo-random quarter turn that the receiver knows how to undo. Remaining peaks are clipped, which allows a louder signal.

One set of 128 tones is called a **symbol**. An inverse FFT adds the tones together into sound.

### 4. The listener finds the message

Each message opens with a chirp, an 85 ms whistle that slides across the whole band. The listener compares incoming sound with a perfect copy of the chirp at every position. A chirp matches itself only at the exact right moment, so this gives the start time, even when the noise is louder than the signal.

The direction carries information too: rising means Quick, falling means Steady or Far.

The loudest match may be an echo, so the listener looks slightly earlier for a direct path that is at least 30% as strong.

### 5. The listener measures the room

Every room makes some tones louder and others quieter, and shifts them all. So the sender plays training symbols that both phones know. The listener divides what it heard by what it expected, and gets the effect of the speaker, the room and the microphone on each tone. It undoes that effect for the rest of the message.

Two copies of the same training symbol should be identical. The difference between them shows how noisy each tone is, so noisy tones get less trust later. Long messages repeat the training regularly, because rooms and hands move.

### 6. Echoes are waited out

Sound bounces off walls, so the end of one symbol overlaps the start of the next. Each symbol therefore begins with a guard interval, a copy of its own ending that the listener skips:

![The receiver skips the guard interval, where the echo of the previous symbol is still ringing](docs/echo.svg)

In Steady and Far, the timing leaves 16 ms for echoes, which is about 5.5 m of extra travel. Quick leaves 8.7 ms, about 3 m.

### 7. The clocks are kept in step

No two phones run at exactly the same speed. A difference of 50 parts per million sounds tiny, but after one second the highest tone has turned by about 134 degrees, enough to read a 0 as a 1. The pilot tones reveal this turning in every symbol. The listener corrects it, and shifts its reading position when the delay passes 6 samples. The same mechanism follows small hand movements.

### 8. The bits are repaired

The listener doesn't decide 0 or 1 straight away. It keeps a confidence for each bit, and adds up the confidence of every copy. The Viterbi algorithm then finds the message that best explains all of the evidence together.

Finally the checksum is recomputed. If it matches, the text appears. If not, you see an error, never wrong text.

### The listener, step by step

```mermaid
stateDiagram-v2
  [*] --> Searching
  Searching --> Training: chirp found
  Training --> Header: room measured
  Header --> Searching: header unreadable
  Header --> Receiving: length and mode known
  Receiving --> Receiving: next symbol
  Receiving --> Searching: message shown
  Receiving --> Searching: damaged or sender stopped
```

### See it live

Open **See inside the signal** after receiving a message. Each dot is one tone. Tight clusters mean a clean signal, and a cloud means noise and echo.

<img src="docs/signal.png" width="320" alt="Two clusters of dots with signal strength, repaired bits and clock difference">

## The three modes

Every mode trades speed for toughness, by repeating bits on more tones and waiting longer for echoes.

| | Quick | Steady | Far |
|---|---|---|---|
| Built for | phones side by side | same table | across the room |
| Bits per tone | 2 | 1 | 1 |
| Tones repeating each bit | 1 | 2 | 8 |
| Data tones / pilots | 112 / 16 | 96 / 32 | 96 / 32 |
| Symbol length | 32 ms | 42.7 ms | 42.7 ms |
| Guard interval | 10.7 ms | 21.3 ms | 21.3 ms |
| Training symbols at the start | 2 | 4 | 4 |
| Speed in a long message | 396 bytes/s | 65 bytes/s | 16 bytes/s |
| "hello" | 0.26 s | 0.78 s | 1.21 s |
| 500 bytes | 1.50 s | 8.42 s | 31.71 s |

You only choose a mode when sending. The listener recognises it automatically.

## The shared password

Sound reaches everyone in the room, so without a password anyone running Airwave nearby can read a message. With one, they receive only a locked message.

```mermaid
flowchart LR
  P[Shared password] --> K[PBKDF2<br/>600,000 rounds]
  R[16 random bytes<br/>new for every message] --> K
  K --> KEY[Key for this message only]
  KEY --> E[AES-256-GCM]
  T[Your text] --> E
  E --> OUT["Random bytes + locked text + 16-byte seal"]
  OUT --> AIR((Sound))
```

1. **A fresh key each time.** Random bytes are mixed with the password, so sending the same words twice gives two unrelated sounds.
2. **Slow on purpose.** Making a key takes 600,000 rounds of hashing. You barely notice it once, but someone guessing passwords pays that price for every guess.
3. **Sealed.** AES-256-GCM hides the text and adds a seal. A wrong password or a changed byte breaks the seal, and the message stays locked.

The random bytes travel openly with the message, which is safe: they are useless without the password. All the cryptography is the browser's own Web Crypto. Airwave only connects the pieces, in `src/crypto.ts`.

Locking adds 32 bytes. For "hello" that means 1.2 s instead of 0.8 s in Steady, and 3.2 s instead of 1.2 s in Far.

**What it does not protect against**

- **Weak passwords.** Someone can record the sound and try passwords later, for as long as they like. Use three or four random words, and never send the password itself through Airwave.
- **A password that leaks later.** It opens every recorded message that used it.
- **Replays.** Someone can play a recording again, and it will open again.
- **Visible facts.** Anyone listening can tell that a message was sent, when, and how long it is.

The password is kept in memory only and is forgotten when the app closes. This design has not been reviewed by a security professional, so don't rely on it where lives or money are at stake.

## Message format

```mermaid
flowchart LR
  A["Chirp<br/>85 ms"] --> B["Gap<br/>11 ms"] --> C["Training<br/>2 or 4 symbols"] --> D["Header<br/>5 bytes"] --> E["Payload + CRC-32<br/>1 to 2048 bytes + 4"]
```

| Header field | Bits | Meaning |
|---|---|---|
| Version | 2 | Currently 1 |
| Type | 3 | 0 is text, 1 is text locked with a password, the rest are unused |
| Pace | 3 | 1 means the payload uses Steady |
| Length | 16 | Payload size in bytes |
| CRC-16 | 16 | Protects the header itself |

Steady starts exactly like Far, so its header has Far's full protection. The header then tells the listener to switch to the faster payload. During long payloads, a training symbol is inserted after every 10 symbols in Quick, or every 12 in Steady and Far.

## How it works offline

The website is only the delivery method. On the first visit a service worker stores every file on the phone, and later visits load from there.

```mermaid
sequenceDiagram
  participant V as Website
  participant A as Phone A
  participant B as Phone B
  Note over V,B: Once, with internet
  V->>A: App files
  V->>B: App files
  Note over A,B: From now on, no network
  A->>B: Message as sound
```

There is no server code, and the page's security policy lets it contact only its own website. Clearing the browser's site data removes the app, and you would need internet once more to get it back.

## Test results

**Real phones:** a first test between two Samsung phones worked. Range has not been measured yet.

**Simulation:** `src/modem/room.ts` imitates a small phone speaker, echoes, background noise, clock differences and movement. The tables show how many 58-byte messages arrived, out of 20 tries per cell for Quick and Far, and 12 for Steady.

The columns show how much stronger the signal is than the noise. At 0 dB they are equal, and below 0 the noise is stronger.

| Quick | 20 dB | 15 dB | 12 dB | 9 dB | 6 dB | 3 dB |
|---|---|---|---|---|---|---|
| Open air | 100% | 100% | 100% | 100% | 95% | 0% |
| Bedroom | 100% | 100% | 85% | 40% | 0% | 0% |
| Echoing living room | 0% | 0% | 0% | 0% | 0% | 0% |
| Far side of a hard room | 0% | 0% | 0% | 0% | 0% | 0% |
| People talking | 80% | 70% | 50% | 0% | 0% | 0% |
| Moving hand | 95% | 85% | 65% | 5% | 0% | 0% |

| Steady | 15 dB | 9 dB | 6 dB | 3 dB | 0 dB | −3 dB |
|---|---|---|---|---|---|---|
| Open air | 100% | 100% | 100% | 100% | 100% | 33% |
| Bedroom | 100% | 100% | 100% | 100% | 100% | 0% |
| Echoing living room | 100% | 100% | 100% | 92% | 0% | 0% |
| Far side of a hard room | 33% | 8% | 0% | 0% | 0% | 0% |
| People talking | 100% | 100% | 100% | 100% | 83% | 0% |
| Moving hand | 100% | 100% | 100% | 100% | 100% | 0% |

| Far | 12 dB | 6 dB | 3 dB | 0 dB | −3 dB | −6 dB |
|---|---|---|---|---|---|---|
| Open air | 100% | 100% | 100% | 100% | 100% | 90% |
| Bedroom | 100% | 100% | 100% | 100% | 100% | 80% |
| Echoing living room | 100% | 100% | 100% | 100% | 100% | 0% |
| Far side of a hard room | 100% | 100% | 100% | 95% | 15% | 0% |
| People talking | 100% | 100% | 100% | 100% | 100% | 65% |

Quick fails in echoing rooms at any volume, because the echoes last longer than its guard interval. That is why Steady exists and is the default.

## Limits

- **Open unless you add a password.** Without one, anyone nearby running Airwave can read your message.
- **Both phones need a version with passwords.** The first version of Airwave shows a locked message as unreadable characters.
- **No confirmation.** The sender isn't told whether the message arrived.
- **One at a time.** Two phones sending together will disturb each other.
- **2048 bytes per message.** That is about 2000 English letters, or 1000 Arabic ones. A password uses 32 of those bytes.
- **The listening screen must stay on.** Airwave asks the phone to keep it awake.

If a message fails, raise the sender's media volume, disconnect headphones, move closer or choose Far. **Copy a test report**, under "See inside the signal", gives the technical details of what the microphone heard.

## Code

Vite, React and TypeScript. The modem uses no signal-processing library, and doesn't depend on the browser, so the tests and benchmark run in Node.

```mermaid
flowchart LR
  UI[React interface] -->|text| TX[transmit.ts]
  TX -->|samples| SP((Speaker))
  MIC((Microphone)) --> TAP[tap.js<br/>audio thread]
  TAP --> ENG[engine.ts]
  ENG --> W[receiver.worker.ts<br/>background thread]
  W --> RX[receive.ts]
  RX -->|events| UI
```

Decoding runs in a background thread, so the interface stays smooth. The app turns off the browser's echo cancellation and noise suppression, because they are designed for voices and would damage the signal.

| File | Job |
|---|---|
| `src/modem/params.ts` | Tones, timing and modes that both phones must share |
| `src/modem/transmit.ts` | Bytes to sound |
| `src/modem/receive.ts` | Finds messages in a live stream of sound |
| `src/modem/sync.ts` | Chirp detector and band filter |
| `src/modem/demod.ts` | Reads one message, symbol by symbol |
| `src/modem/tracker.ts` | Follows clock difference and movement |
| `src/modem/coding.ts` | Error correction and checksums |
| `src/modem/frame.ts` | Header, payload and training schedule |
| `src/modem/symbols.ts` | Chirp, training pattern and shuffling order |
| `src/modem/fft.ts`, `rng.ts` | Fourier transform and repeatable random numbers |
| `src/modem/room.ts` | The simulated room |
| `src/crypto.ts` | Locks and unlocks messages with the shared password |
| `src/audio/` | Microphone, speaker and background thread |
| `src/useAirwave.ts` | Connects the audio to the interface |
| `tests/`, `scripts/` | Tests, benchmark and diagram generator |

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm test
npm run build
npm run bench -- 20 steady   # takes several minutes
npm run diagrams   # redraws the figures in docs/
```

Or with Docker, without installing Node:

```sh
docker run --rm -it -v "$PWD":/app -w /app -p 5173:5173 node:24-slim sh -c "npm install && npm run dev"
```

Browsers allow the microphone only on https or localhost. To test on phones, use a deployed copy.

## Glossary

| Term | Meaning |
|---|---|
| **OFDM** | Sending many slow tones in parallel instead of one fast signal |
| **Symbol** | One set of 128 tones, played together |
| **Phase** | Where in its cycle a wave starts |
| **Pilot** | A tone with a known value, used as a reference |
| **Chirp** | A whistle that slides in pitch and marks the start |
| **Guard interval** | The part of each symbol that is skipped, so echoes can fade |
| **FFT** | The calculation that splits sound into its separate tones |
| **Viterbi** | The algorithm that finds the most likely original bits |
| **CRC** | A checksum that reveals whether anything changed |
| **SNR** | How much stronger the signal is than the noise, in dB |
