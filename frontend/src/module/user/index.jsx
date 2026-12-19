import '@fontsource/noto-sans-devanagari/400.css'
import '@fontsource/noto-sans-devanagari/600.css'
import '@fontsource/noto-sans-devanagari/700.css'
import '@fontsource/noto-sans-telugu/400.css'
import '@fontsource/noto-sans-telugu/600.css'
import '@fontsource/noto-sans-telugu/700.css'
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/600.css'
import '@fontsource/roboto/700.css'
import '@fontsource/roboto/800.css'
import { palettes } from '@app/theme'
import { useMemo } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AppProvider from './context/AppProvider'
import { useThemeMode } from './hooks'
import UserRoutes from './routes/UserRoutes'
import './styles/user.css'

// The app's own colours, as CSS variables. For example, accentSoft becomes --accentSoft.
const variables = (colors) => Object.fromEntries(Object.entries(colors).map(([name, value]) => [`--${name}`, value]))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Only connection and server problems are worth trying again. A refused request won't change.
      retry: (count, error) => count < 2 && (error.status === 0 || error.status >= 500),
    },
  },
})

export default function UserModule() {
  const [mode] = useThemeMode()
  const theme = useMemo(() => variables(palettes[mode]), [mode])
  return (
    <div className="web" data-theme={mode} style={theme}>
      <QueryClientProvider client={queryClient}>
        <AppProvider>
          <UserRoutes />
        </AppProvider>
      </QueryClientProvider>
    </div>
  )
}
