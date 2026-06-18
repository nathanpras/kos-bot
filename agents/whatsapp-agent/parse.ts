/**
 * Ekstrak pesan dari payload WhatsApp Cloud API menjadi bentuk internal.
 * Menangkap `id` (untuk de-dup) dan `kind` (untuk menangani tiap tipe pesan).
 */
export type MsgKind = 'text' | 'image' | 'audio' | 'document' | 'sticker' | 'location' | 'contacts' | 'unknown'

export interface IncomingMessage {
  id: string
  from: string
  text: string
  kind: MsgKind
  hasImage: boolean
  imageId?: string
}

const KNOWN: MsgKind[] = ['text', 'image', 'audio', 'document', 'sticker', 'location', 'contacts']

export function parseMessages(body: any): IncomingMessage[] {
  const out: IncomingMessage[] = []
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const msg of change?.value?.messages ?? []) {
        const kind: MsgKind = KNOWN.includes(msg.type) ? msg.type : 'unknown'
        if (kind === 'image') {
          out.push({
            id: msg.id ?? '',
            from: msg.from,
            text: msg.image?.caption ?? '',
            kind,
            hasImage: true,
            imageId: msg.image?.id,
          })
        } else {
          out.push({
            id: msg.id ?? '',
            from: msg.from,
            text: kind === 'text' ? (msg.text?.body ?? '') : '',
            kind,
            hasImage: false,
          })
        }
      }
    }
  }
  return out
}
