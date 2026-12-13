import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useDebounce } from '../../hooks/useDebounce';
type Groups = {
  employees: { id: string; user: { name: string; email: string } }[];
  departments: { id: string; name: string }[];
  projects: { id: string; name: string }[];
  roles: { id: string; name: string }[];
};
export function GlobalSearch({ onNavigate }: { onNavigate: (page: string) => void }) {
  const [value, setValue] = useState(''),
    [open, setOpen] = useState(false);
  const q = useDebounce(value.trim(), 250);
  const results = useQuery({
    queryKey: ['global-search', q],
    queryFn: () => apiClient.get<{ data: Groups }>(`/search?q=${encodeURIComponent(q)}`),
    enabled: q.length > 1,
  });
  const groups = results.data?.data;
  const count =
    (groups?.employees.length ?? 0) +
    (groups?.departments.length ?? 0) +
    (groups?.projects.length ?? 0) +
    (groups?.roles.length ?? 0);
  return (
    <div className="global-search">
      <label className="searchbox">
        <Search size={16} />
        <input
          placeholder="Search anything..."
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setValue('');
            }
            if (e.key === 'Enter' && count) {
              const next = groups?.employees.length
                ? 'Employees'
                : groups?.departments.length
                  ? 'Departments'
                  : groups?.projects.length
                    ? 'Projects'
                    : 'Roles & permissions';
              onNavigate(next);
              setOpen(false);
            }
          }}
        />
        <kbd>Ctrl K</kbd>
      </label>
      {open && q.length > 1 && (
        <div className="search-results">
          <div className="search-results-head">
            {results.isLoading ? 'Searching…' : `${count} results`}
          </div>
          {groups?.employees.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                onNavigate('Employees');
                setOpen(false);
              }}
            >
              <span>EMPLOYEE</span>
              <b>{x.user.name}</b>
              <small>{x.user.email}</small>
            </button>
          ))}
          {groups?.departments.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                onNavigate('Departments');
                setOpen(false);
              }}
            >
              <span>DEPARTMENT</span>
              <b>{x.name}</b>
            </button>
          ))}
          {groups?.projects.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                onNavigate('Projects');
                setOpen(false);
              }}
            >
              <span>PROJECT</span>
              <b>{x.name}</b>
            </button>
          ))}
          {groups?.roles.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                onNavigate('Roles & permissions');
                setOpen(false);
              }}
            >
              <span>ROLE</span>
              <b>{x.name}</b>
            </button>
          ))}
          {!count && !results.isLoading && (
            <div className="search-no-results">No matches found</div>
          )}
          <button className="search-dismiss" onClick={() => setOpen(false)}>
            Close
          </button>
        </div>
      )}
    </div>
  );
}
