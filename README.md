# Airwave

Send text between two phones using only a speaker and a microphone. No internet, no Bluetooth, no account.

One phone taps **Start listening**, the other types a message and taps **Send with sound**. After the first visit the whole app is stored on the phone, so it keeps working in airplane mode.

## How it works

```
text → checksum → error-correcting code → 128 tones → speaker → air
air → microphone → find the chirp → measure the room → 128 tones → repair → text
```

The modem is written from scratch in TypeScript, with no signal-processing library:

- **OFDM** on 128 carriers between 1.5 and 7.5 kHz, the same idea as Wi-Fi and 4G
- **Chirp detection** with an FFT matched filter; the chirp's direction announces the mode
- **Channel estimation** from known training symbols, repeated during long messages
- **Pilot tracking** that follows clock drift between the phones and small hand movements
- **Convolutional code** (K=7, rate 1/2) with soft-decision Viterbi and interleaving
- **CRC-16 and CRC-32**, so a damaged message is reported and never shown

| Mode | Built for | 58 bytes | 500 bytes |
|---|---|---|---|
| Quick | phones side by side | 0.4 s | 1.5 s |
| Steady | same table | 1.6 s | 8.4 s |
| Far | across the room | 4.5 s | 31.7 s |

Messages can be up to 2048 bytes in any language.

## Measured in simulated rooms

`src/modem/room.ts` imitates a small phone speaker, echoes, background noise, clock drift and movement. Share of 58-byte messages received, with an echoing living room (0.5 s reverb, echoes as strong as the direct sound):

| Signal above noise | 15 dB | 6 dB | 3 dB | 0 dB |
|---|---|---|---|---|
| Quick | 0% | 0% | 0% | not tested |
| Steady | 100% | 100% | 92% | 0% |
| Far | not tested | 100% | 100% | 100% |

Quick needs a weak echo, which is why the phones must be close together: in a bedroom with quieter echoes it reaches 100% at 15 dB. These are simulations. Real range depends on the phones, their volume and the room.

Run it yourself with `npm run bench -- 20 steady`. It takes several minutes.

## Good to know

- Messages are **not encrypted**. Anyone nearby running Airwave can receive them.
- Turn the sender's media volume all the way up.
- The page must be served over https (or localhost), or the browser blocks the microphone.
- If something fails, open **See inside the signal** and use **Copy a test report**.

## Run it

```sh
npm install
npm run dev
npm test
npm run build
```

Or without installing Node:

```sh
docker run --rm -it -v "$PWD":/app -w /app -p 5173:5173 node:24-slim sh -c "npm install && npm run dev"
```

Built with Vite, React and TypeScript.
