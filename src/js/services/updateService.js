/**
 * Registro do service worker e aviso de versão nova
 */

const CHECK_INTERVAL = 60 * 60 * 1000;

/** Em desenvolvimento, o cache esconderia as edições nos arquivos */
const isDevelopment = () =>
  Boolean(import.meta.env?.DEV) || ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

export const UpdateService = {
  /**
   * @param {{ onUpdateReady: (apply: Function) => void, onOfflineReady: Function }} callbacks
   *   `apply` ativa a versão nova e recarrega; quem chama decide quando
   */
  async init({ onUpdateReady, onOfflineReady }) {
    if (!('serviceWorker' in navigator) || isDevelopment()) return;

    let reloading = false;
    const reload = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    // Aceita em uma aba, a versão nova passa a servir todas: as outras precisam recarregar também
    navigator.serviceWorker.addEventListener('controllerchange', reload);

    try {
      const registration = await navigator.serviceWorker.register(new URL('sw.js', document.baseURI));

      const offer = (worker) =>
        onUpdateReady(() => {
          // Página aberta com Ctrl+Shift+R não recebe controllerchange
          worker.addEventListener('statechange', () => worker.state === 'activated' && reload());
          worker.postMessage('activate');
        });

      if (registration.waiting && registration.active) offer(registration.waiting);
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        const isFirst = !registration.active;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && !isFirst) offer(worker);
          if (worker.state === 'activated' && isFirst) onOfflineReady();
        });
      });

      // App instalado no celular pode ficar dias aberto em segundo plano sem recarregar
      let lastCheck = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastCheck < CHECK_INTERVAL) return;
        lastCheck = Date.now();
        registration.update().catch(() => {});
      });
    } catch (err) {
      console.warn('Uso sem internet indisponível:', err);
    }
  },
};
