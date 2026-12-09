// One anonymous id per browser. A real app would use a logged-in user id.
function getSessionId() {
  let id = localStorage.getItem('sid');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('sid', id);
  }
  return id;
}

async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-session-id': getSessionId() },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, details: data.details });
  }
  return data;
}

export const api = {
  shows: () => request('/shows'),
  sections: (showId) => request(`/shows/${showId}/sections`),
  seats: (showId, section) => request(`/shows/${showId}/sections/${section}/seats`),
  hold: (showId, seatIds) => request('/holds', { method: 'POST', body: { showId, seatIds } }),
  getHold: (id) => request(`/holds/${id}`),
  pay: (id, paymentToken) => request(`/holds/${id}/pay`, { method: 'POST', body: { paymentToken } }),
  release: (id) => request(`/holds/${id}`, { method: 'DELETE' }),
};
