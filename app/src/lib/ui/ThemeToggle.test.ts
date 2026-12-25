import { describe, it, expect, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/svelte'
import ThemeToggle from './ThemeToggle.svelte'
import { settings, setUiMode } from '../settings.svelte'

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
  setUiMode('classic')
})

describe('ThemeToggle', () => {
  it('cycles system -> light -> dark and stamps the root', async () => {
    const { getByRole } = render(ThemeToggle)
    const btn = getByRole('button', { name: /Tema:/i })
    await fireEvent.click(btn) // light
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')
    await fireEvent.click(btn) // dark
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('bbb-theme')).toBe('dark')
  })

  it('renders v2 toggle button and toggles uiMode on click', async () => {
    const { getByTestId, queryByTestId } = render(ThemeToggle)
    const v2Btn = getByTestId('v2-toggle')
    expect(v2Btn.textContent).toContain('✨ V2 Tasarım')
    expect(queryByTestId('font-scale-group')).toBeNull()

    await fireEvent.click(v2Btn)
    expect(settings.uiMode).toBe('v2')
    expect(v2Btn.textContent).toContain('✨ V3 Tasarım')
    expect(getByTestId('font-scale-group')).toBeInTheDocument()
  })

  it('cycles classic -> v2 -> v3 -> v4 -> classic with one button', async () => {
    setUiMode('classic')
    const { getByTestId } = render(ThemeToggle)
    const btn = getByTestId('v2-toggle')
    await fireEvent.click(btn)
    expect(settings.uiMode).toBe('v2')
    await fireEvent.click(btn)
    expect(settings.uiMode).toBe('v3')
    expect(document.documentElement.getAttribute('data-look')).toBe('v3')
    expect(document.documentElement.getAttribute('data-ui')).toBe('v2')
    expect(btn.textContent).toContain('V4')
    await fireEvent.click(btn)
    expect(settings.uiMode).toBe('v4')
    expect(document.documentElement.getAttribute('data-skin')).toBe('glass')
    await fireEvent.click(btn)
    expect(settings.uiMode).toBe('classic')
    expect(document.documentElement.hasAttribute('data-look')).toBe(false)
  })

  it('allows scaling font size when v2 is active', async () => {
    setUiMode('v2')
    const { getByRole } = render(ThemeToggle)
    const btn16 = getByRole('button', { name: 'Okuma boyutu: 16px' })
    const btn20 = getByRole('button', { name: 'Okuma boyutu: 20px' })

    await fireEvent.click(btn16)
    expect(settings.fontScale).toBe(16)

    await fireEvent.click(btn20)
    expect(settings.fontScale).toBe(20)
  })
})
