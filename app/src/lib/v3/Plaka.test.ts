import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import Plaka from './Plaka.svelte'
import Kapak from './Kapak.svelte'

describe('Plaka', () => {
  it('keeps items without area reachable', async () => {
    const sec = vi.fn()
    const dilimler = [
      { key: 'a', ad: 'Dolu', deger: 10, yazi: '10' },
      { key: 'b', ad: 'Boş', deger: 0, yazi: '0' },
    ]
    const { container } = render(Plaka, { props: { etiket: 'harita', dilimler, sec } })
    expect(container.querySelectorAll('button.karo').length).toBe(1)
    const bos = [...container.querySelectorAll<HTMLButtonElement>('.v3-kucukler button')].find((b) => b.textContent?.includes('Boş'))
    await fireEvent.click(bos!)
    expect(sec.mock.calls[0][0]).toBe('b')
  })

  it('leaves out a second line that would be cut off, keeping it in the label', () => {
    const uzun = 'nakit -₺305.517,51 · $26,365.00 ve daha fazlası'
    const dilimler = [{ key: 'a', ad: 'Kurum', deger: 10, yazi: '10', alt: uzun }]
    const { container } = render(Plaka, { props: { etiket: 'harita', yukseklik: 200, dilimler: [...dilimler, { key: 'b', ad: 'Diğer', deger: 10, yazi: '10' }] } })
    const karo = container.querySelector('button.karo')!
    expect(karo.textContent).not.toContain(uzun)
    expect(karo.getAttribute('aria-label')).toContain(uzun)
  })
})

describe('Kapak', () => {
  it('puts each currency on its own line', () => {
    const { container } = render(Kapak, { props: { baslik: 'Borç', buyuk: '₺1 · $2' } })
    expect([...container.querySelectorAll('.parca')].map((p) => p.textContent)).toEqual(['₺1', '$2'])
  })
})
