import type { PlayStatus } from '../../../engine/types';

export const STATUS_LABEL: Record<PlayStatus, string> = {
  idle: 'Pronto',
  loading: 'Carregando…',
  playing: 'NO AR',
  paused: 'Pausado',
  interval: 'Intervalo',
  held: 'Aguardando',
  stopped: 'Parado',
  ended: 'Fila concluída',
};
