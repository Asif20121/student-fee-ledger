export const ErrorBox = ({ error }) => (error ? <div className="msg error" role="alert">⚠ {error}</div> : null);
export const OkBox = ({ text }) => (text ? <div className="msg ok" role="status">✓ {text}</div> : null);
export const Loading = ({ loading }) => (loading ? <p className="muted">লোড হচ্ছে…</p> : null);
