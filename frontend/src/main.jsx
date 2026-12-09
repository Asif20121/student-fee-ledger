import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './index.css';

class Boundary extends React.Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (this.state.err)
      return (
        <div className="card msg error">
          পাতাটি দেখাতে গিয়ে সমস্যা হয়েছে। <button onClick={() => location.reload()}>পাতা reload করুন</button>
        </div>
      );
    return this.props.children;
  }
}
createRoot(document.getElementById('root')).render(<Boundary><App /></Boundary>);
