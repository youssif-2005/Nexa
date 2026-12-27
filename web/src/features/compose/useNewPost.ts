import { useNavigate } from 'react-router-dom';
import type { ComposeState } from './parts';

/** Where "make a post" goes from any tool: the one guided page, with what is already known filled in. */
export function useNewPost() {
  const navigate = useNavigate();
  return (state: ComposeState) => navigate('/app/create', { state });
}
