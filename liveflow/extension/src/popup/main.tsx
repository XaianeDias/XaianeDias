import React from 'react';
import { createRoot } from 'react-dom/client';
import '../app/index.css';
import { LayoutDashboard, MonitorPlay, Radio, Settings } from 'lucide-react';
import { loadSettings } from '../shared/library';

const open = (path: string) => chrome.runtime.sendMessage({ type: 'open', path }).finally(() => window.close());

function openOutput() {
  loadSettings().then((s) => {
    const h = Math.min(screen.availHeight - 40, 960);
    chrome.windows.create({ url: chrome.runtime.getURL('output.html'), type: 'popup', height: h, width: Math.round((h - 30) * (s.width / s.height)) });
    window.close();
  });
}

function Popup() {
  return (
    <div className="w-[300px] space-y-3 p-4">
      <div className="flex items-center gap-3">
        <img src="./icons/icon48.png" className="h-10 w-10 rounded-xl" alt="" />
        <div>
          <div className="bg-gradient-to-r from-brand-300 to-hot-300 bg-clip-text text-lg font-extrabold text-transparent">LiveFlow</div>
          <div className="text-xs text-ink-400">TikTok Live Assistant</div>
        </div>
      </div>
      <button className="btn-primary w-full py-3" onClick={() => open('app.html#/live')}><Radio size={18} /> Painel da Live</button>
      <div className="grid grid-cols-3 gap-2">
        <button className="btn-ghost flex-col px-2 py-3 text-[11px]" onClick={() => open('app.html#/')}><LayoutDashboard size={18} /> Dashboard</button>
        <button className="btn-ghost flex-col px-2 py-3 text-[11px]" onClick={openOutput}><MonitorPlay size={18} /> Saída</button>
        <button className="btn-ghost flex-col px-2 py-3 text-[11px]" onClick={() => open('app.html#/settings')}><Settings size={18} /> Ajustes</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Popup />
  </React.StrictMode>,
);
