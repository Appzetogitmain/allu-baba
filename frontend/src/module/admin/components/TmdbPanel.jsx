import { api } from '../api/client'
import { useAction, useGet } from '../hooks'

/**
 * On the Movies page: whether films come in from TMDB, when they last did, and a button to import the latest now.
 * The server also imports every 12 hours by itself.
 */
export default function TmdbPanel() {
  const status = useGet('/admin/tmdb').data
  const sync = useAction(() => api.post('/admin/tmdb/sync'), (r) => `TMDB: ${r.added} new films, ${r.updated} updated${r.failed ? `, ${r.failed} failed` : ''}`)
  if (!status) return null
  const when = status.last ? new Date(status.last.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : null
  return (
    <section className="tmdb-panel">
      <div>
        <strong>Films from TMDB</strong>
        <p>
          {status.enabled
            ? `${status.imported} films come from TMDB, with posters, ratings, cast, trailers and reviews. ${when ? `Last import ${when}.` : 'Not imported yet.'} New Telugu and Hindi films are added every 12 hours.`
            : 'Not set up. Add a free TMDB API key (themoviedb.org → Settings → API) to the server as TMDB_API_KEY, then latest films are imported every 12 hours.'}
        </p>
        {sync.error && <p className="alert" role="alert">{sync.error.message}</p>}
      </div>
      {status.enabled && (
        <button className="button primary" disabled={sync.isPending} onClick={() => sync.mutate()}>
          {sync.isPending ? 'Importing… (this can take a minute)' : 'Import latest from TMDB'}
        </button>
      )}
    </section>
  )
}
