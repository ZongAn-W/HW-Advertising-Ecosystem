const API_BASE = '/api';

async function request(path, { method = 'GET', body, headers = {}, signal, keepalive = false } = {}) {
  const options = { method, credentials: 'include', headers: { ...headers }, signal };
  if (keepalive) options.keepalive = true;
  if (body instanceof FormData) {
    options.body = body;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, options);
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('网络连接失败，请检查服务是否已启动');
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const error = new Error(data?.error || `请求失败（${response.status}）`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function toQuery(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export const api = {
  auth: {
    me: () => request('/auth/me'),
    logout: () => request('/auth/logout', { method: 'POST' }),
    wechatAuthorize: (payload = {}) => request('/auth/wechat/authorize', { method: 'POST', body: payload }),
  },
  ads: {
    serve: (slotCode, { signal } = {}) => request(`/ads/serve${toQuery({ slotCode })}`, { signal }),
    impression: (requestId, { keepalive = false } = {}) => request('/ads/impression', { method: 'POST', body: { requestId }, keepalive }),
    clickUrl: (requestId, returnTo) => `/api/ads/click${toQuery({ requestId, returnTo })}`,
  },
  users: {
    get: (id) => request(`/users/${id}`),
    videos: (id, type = 'works') => request(`/users/${id}/videos${toQuery({ type })}`),
    updateMe: (payload) => request('/users/me', { method: 'PATCH', body: payload }),
    follow: (id) => request(`/users/${id}/follow`, { method: 'POST' }),
  },
  videos: {
    list: (params = {}) => request(`/videos${toQuery(params)}`),
    get: (id) => request(`/videos/${id}`),
    view: (id) => request(`/videos/${id}/view`, { method: 'POST' }),
    share: (id) => request(`/videos/${id}/share`, { method: 'POST' }),
    like: (id) => request(`/videos/${id}/like`, { method: 'POST' }),
    favorite: (id) => request(`/videos/${id}/favorite`, { method: 'POST' }),
    comments: (id) => request(`/videos/${id}/comments`),
    addComment: (id, content) => request(`/videos/${id}/comments`, { method: 'POST', body: { content } }),
    deleteComment: (commentId) => request(`/comments/${commentId}`, { method: 'DELETE' }),
  },
  discover: () => request('/discover'),
};

export function uploadVideo(formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/videos`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100);
        resolve(data);
      } else {
        const error = new Error(data?.error || `上传失败（${xhr.status}）`);
        error.status = xhr.status;
        reject(error);
      }
    };
    xhr.onerror = () => reject(new Error('网络异常，上传失败'));
    xhr.onabort = () => reject(new Error('上传已取消'));
    xhr.send(formData);
  });
}
