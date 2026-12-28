import { Receiver, type ReceiverEvent } from '../modem/receive.ts'

const receiver = new Receiver((event: ReceiverEvent) => postMessage(event))

onmessage = (message: MessageEvent<Float32Array>) => receiver.push(message.data)
