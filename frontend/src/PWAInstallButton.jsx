import {useState,useEffect} from 'react';
import Button from 'react-bootstrap/Button';
import Modal from 'react-bootstrap/Modal';
import {modalExitProps} from './components/modalExitGuard.js';
import {FiDownload,FiShare} from 'react-icons/fi';
import usePwaInstallButton from './store/pwaInstallButton';
import {isSafari,isAppleMobile} from './browser.js';
import {tx} from './i18n.js';

function PWAInstallButton() {
  const deferredPrompt=usePwaInstallButton((state)=>state.deferredPrompt);
  const setDeferredPrompt=usePwaInstallButton((state)=>state.setDeferredPrompt);
  const [showGuide,setShowGuide]=useState(false);
  const standalone=(navigator.standalone===true) || (window.matchMedia?.('(display-mode: standalone)')?.matches===true);

  useEffect(()=>{
    if (standalone) {
      return;
    }
    const onPrompt=(event)=>{
      event.preventDefault();
      setDeferredPrompt(event);
    };
    const onInstalled=()=>setDeferredPrompt(null);
    window.addEventListener('beforeinstallprompt',onPrompt);
    window.addEventListener('appinstalled',onInstalled);
    return ()=>{
      window.removeEventListener('beforeinstallprompt',onPrompt);
      window.removeEventListener('appinstalled',onInstalled);
    };
  },[standalone,setDeferredPrompt]);

  if ((standalone) || ((!deferredPrompt) && (!isSafari))) {
    return null;
  }

  const install=async ()=>{
    if (!deferredPrompt) {
      // Safari позволяет установить сайт только через меню браузера.
      setShowGuide(true);
      return;
    }
    // Событие Chromium одноразовое, даже если пользователь отменил установку.
    setDeferredPrompt(null);
    try {
      await deferredPrompt.prompt();
    } catch (err) {
      console.warn('Не удалось открыть окно установки приложения',err);
    }
  };

  const close=()=>setShowGuide(false);
  return (
    <>
      <Button type="button" onClick={install} style={{margin:'auto auto 0'}}>
        <FiDownload aria-hidden="true" className="mr-1"/>{tx('pwa.install')}
      </Button>
      <Modal {...modalExitProps} show={showGuide} centered onHide={close}
        dialogClassName="pwa-install-dialog" aria-labelledby="pwa-install-title">
        <Modal.Header closeButton>
          <img src="/apple-touch-icon.png" alt="" width="46" height="46"/>
          <div>
            <Modal.Title id="pwa-install-title">{tx('pwa.install')}</Modal.Title>
            <small>Safari · {(isAppleMobile)?'iPhone / iPad':'macOS'}</small>
          </div>
        </Modal.Header>
        <Modal.Body>
          <ol>
            <li>{tx((isAppleMobile)?'pwa.shareMobile':'pwa.shareMac')} <FiShare aria-hidden="true"/></li>
            <li>{tx((isAppleMobile)?'pwa.addHome':'pwa.addDock')}</li>
            <li>{tx((isAppleMobile)?'pwa.confirmMobile':'pwa.confirmMac')}</li>
          </ol>
        </Modal.Body>
        <Modal.Footer>
          <Button onClick={close}>{tx('common.close')}</Button>
        </Modal.Footer>
      </Modal>
    </>
  );
}

export default PWAInstallButton;
