/**
 * Map kontak dari sinkronisasi Baileys: id/lid/nomor → nama yang DISIMPAN owner
 * di address book (Contact.name), mis. "B2 Heni". Dipakai untuk menebak kamar.
 * `notify` (pushName yang diset penghuni sendiri) sengaja TIDAK dipakai — tak andal.
 */
type RawContact = { id?: string; lid?: string; phoneNumber?: string; name?: string; notify?: string }

const byKey = new Map<string, string>() // localpart → name

function localPart(jidOrNumber: string | undefined): string | null {
  if (!jidOrNumber) return null
  const lp = jidOrNumber.split('@')[0].trim()
  return lp || null
}

export function rememberContact(c: RawContact): void {
  if (!c.name) return // hanya simpan nama address-book
  for (const k of [c.id, c.lid, c.phoneNumber]) {
    const lp = localPart(k)
    if (lp) byKey.set(lp, c.name)
  }
}

export function contactName(from: string): string | undefined {
  const lp = localPart(from)
  return lp ? byKey.get(lp) : undefined
}

/** Ambil kamar dari nama kontak: token di depan ("B2 Heni"→B2) atau di belakang ("Raffles 23"→23). */
export function parseKamar(nama: string | undefined): string | null {
  if (!nama) return null
  const depan = nama.match(/^\s*([A-Za-z]?\d{1,3}[A-Za-z]?)\b/)
  if (depan) return depan[1].toUpperCase()
  const belakang = nama.match(/\b(\d{1,3}[A-Za-z]?)\s*$/)
  if (belakang) return belakang[1].toUpperCase()
  return null
}

/** Khusus test. */
export function _resetContacts(): void {
  byKey.clear()
}
