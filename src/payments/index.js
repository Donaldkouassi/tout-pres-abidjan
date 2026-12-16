import { CONFIG } from '../config.js';
import { directProvider } from './direct.js';
import { sandboxProvider } from './sandbox.js';
import { cinetpayProvider } from './cinetpay.js';
import { waveProvider } from './wave.js';

export function getPaymentProvider(operator) {
  if (CONFIG.paymentMode === 'direct') {
    return directProvider;
  }
  if (CONFIG.paymentMode === 'wave' && operator === 'wave' && CONFIG.wave.apiKey) {
    return waveProvider;
  }
  if (CONFIG.paymentMode === 'cinetpay') {
    if (operator === 'wave' && CONFIG.wave.apiKey) {
      return waveProvider;
    }
    return cinetpayProvider;
  }
  if (CONFIG.paymentMode === 'wave') {
    return waveProvider;
  }
  return sandboxProvider;
}

export { directProvider, sandboxProvider, cinetpayProvider, waveProvider };
