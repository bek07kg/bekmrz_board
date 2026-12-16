import { createContext, useContext } from 'react'

/** Куда можно перейти в программе. */
export type View =
  /** Карта: focusNodeId — показать узел (предки раскроются), expandId — раскрыть этого паука, routineId — открыть регулярное дело. */
  | { screen: 'map'; focusNodeId?: string; expandId?: string; routineId?: string }
  | { screen: 'space'; nodeId: string; taskId?: string }
  | { screen: 'calendar'; date?: string }

export const NavContext = createContext<(v: View) => void>(() => {})

/** `const navigate = useNavigate(); navigate({ screen: 'space', nodeId, taskId })` */
export const useNavigate = () => useContext(NavContext)
