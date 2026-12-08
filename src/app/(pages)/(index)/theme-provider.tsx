"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react"

type Theme = "dark" | "light" | "system"
export type DarkClassName = "dark" | "dark_v2"

interface ThemeContextType {
  theme: Theme
  setTheme: (theme: Theme) => void
  resolvedTheme: "dark" | "light"
  /**
   * 화면(시스템)별 다크 클래스 덮어쓰기 — 예: odorAdminV2 는 프로젝트와 무관하게 dark_v2.
   * null 이면 Provider 의 darkClassName(프로젝트 기본)으로 돌아간다.
   */
  setDarkClassOverride: (cls: DarkClassName | null) => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

function resolveTheme(theme: Theme): "dark" | "light" {
  if (theme === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
  }
  return theme
}

/** html class·localStorage를 클릭 시점(동기)에 반영 — useEffect 지연으로 테마가 늦게 바뀌는 것 방지 */
function applyDomTheme(
  theme: Theme,
  darkClassName: DarkClassName
): "dark" | "light" {
  const root = window.document.documentElement
  const resolved = resolveTheme(theme)
  root.classList.remove("light", "dark", "dark_v2")
  root.classList.add(resolved === "dark" ? darkClassName : "light")
  try {
    localStorage.setItem("theme", theme)
  } catch {
    /* ignore */
  }
  return resolved
}

function readClientThemeBootstrap(): {
  theme: Theme
  resolved: "dark" | "light"
} {
  if (typeof window === "undefined") {
    return { theme: "system", resolved: "light" }
  }
  try {
    const stored = localStorage.getItem("theme") as Theme | null
    const theme = stored ?? "system"
    const root = document.documentElement
    /** head 인라인 스크립트가 이미 붙인 클래스 우선 — 첫 페인트 light 깜빡임 방지 */
    if (
      root.classList.contains("dark") ||
      root.classList.contains("dark_v2")
    ) {
      return { theme, resolved: "dark" }
    }
    if (root.classList.contains("light")) {
      return { theme, resolved: "light" }
    }
    return { theme, resolved: resolveTheme(theme) }
  } catch {
    return { theme: "system", resolved: "light" }
  }
}

function readStoredTheme(): Theme {
  try {
    return (localStorage.getItem("theme") as Theme | null) ?? "system"
  } catch {
    return "system"
  }
}

export function ThemeProvider({
  children,
  darkClassName = "dark",
}: {
  children: React.ReactNode
  /** odor_ph 등 — 다크 시 html에 붙일 클래스 (기본 dark) */
  darkClassName?: DarkClassName
}) {
  const [theme, setThemeState] = useState<Theme>(
    () => readClientThemeBootstrap().theme
  )
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">(
    () => readClientThemeBootstrap().resolved
  )
  const [darkClassOverride, setDarkClassOverrideState] = useState<DarkClassName | null>(null)
  const effectiveDarkClass = darkClassOverride ?? darkClassName
  /** setTheme 이 같은 틱의 override 변경도 바로 쓰도록 ref 로 보관 */
  const effectiveDarkClassRef = useRef<DarkClassName>(effectiveDarkClass)

  const setTheme = useCallback((next: Theme) => {
    const resolved = applyDomTheme(next, effectiveDarkClassRef.current)
    setThemeState(next)
    setResolvedTheme(resolved)
  }, [])

  const setDarkClassOverride = useCallback(
    (cls: DarkClassName | null) => {
      const nextClass = cls ?? darkClassName
      effectiveDarkClassRef.current = nextClass
      setDarkClassOverrideState(cls)
      if (typeof window === "undefined") return
      /** 현재 다크면 클래스만 즉시 교체 (dark ↔ dark_v2) */
      const resolved = applyDomTheme(readStoredTheme(), nextClass)
      setResolvedTheme(resolved)
    },
    [darkClassName]
  )

  useEffect(() => {
    effectiveDarkClassRef.current = effectiveDarkClass
    const initial = readStoredTheme()
    const resolved = applyDomTheme(initial, effectiveDarkClass)
    setThemeState(initial)
    setResolvedTheme(resolved)

    const mq = window.matchMedia("(prefers-color-scheme: dark)")
    const onSystemChange = () => {
      if (readStoredTheme() !== "system") return
      const nextResolved = applyDomTheme("system", effectiveDarkClassRef.current)
      setResolvedTheme(nextResolved)
    }
    mq.addEventListener("change", onSystemChange)
    return () => mq.removeEventListener("change", onSystemChange)
  }, [effectiveDarkClass])

  return (
    <ThemeContext.Provider value={{ theme, setTheme, resolvedTheme, setDarkClassOverride }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider")
  }
  return context
}

/** Provider 밖·SSR/HMR 경계에서도 안전. 없으면 light */
export function useResolvedThemeSafe(): "dark" | "light" {
  const context = useContext(ThemeContext)
  return context?.resolvedTheme ?? "light"
}
