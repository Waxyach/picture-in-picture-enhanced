import { render } from 'preact';
import { FirefoxPipBridge } from './bridge';
import { NativePipApp } from './NativePipApp';

const ROOT_ID = 'pip-enhanced-native-root';

function mountNativePip(): void {
  const doc = window.document;
  if (!doc?.body || doc.getElementById(ROOT_ID)) return;

  const root = doc.createElement('div');
  root.id = ROOT_ID;
  doc.body.appendChild(root);

  const bridge = new FirefoxPipBridge(window);
  render(<NativePipApp pipWindow={window} bridge={bridge} />, root);
}

if (window.document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', mountNativePip, { once: true });
} else {
  mountNativePip();
}
