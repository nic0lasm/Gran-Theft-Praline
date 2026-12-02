// How the chains of the street letter their fronts: the colours of their
// fascia and of their name, the cut of the letters, their case and spacing,
// a panel or letters fixed straight on the stone. Only the lettering of the
// name, no logo; keyed by the shop's name as OpenStreetMap writes it.
//
// bg: the panel's colour (none: letters on the stone); font: sans, serif or
// didone; weight, italic; upper or lower case, or the text as painted.

export const CHAINS = {
  Zara: { fg: '#111111', font: 'didone', upper: true, spacing: 0.06 },
  Uniqlo: { bg: '#e60012', fg: '#ffffff', font: 'sans', weight: 700, upper: true },
  Decathlon: { bg: '#0082c3', fg: '#ffffff', font: 'sans', weight: 700, upper: true },
  Darty: { bg: '#e30613', fg: '#ffffff', font: 'sans', weight: 700, upper: true },
  Hema: { bg: '#d6001c', fg: '#ffffff', font: 'sans', weight: 700, upper: true },
  "Levi's": { bg: '#c41230', fg: '#ffffff', font: 'sans', weight: 700 },
  Adidas: { bg: '#111111', fg: '#ffffff', font: 'sans', weight: 700, lower: true },
  'Foot Locker': { bg: '#111111', fg: '#ffffff', font: 'sans', weight: 700, italic: true },
  'The North Face': { bg: '#111111', fg: '#ffffff', font: 'sans', weight: 700, lower: true },
  Superdry: { bg: '#111111', fg: '#ffffff', font: 'sans', weight: 800, text: 'SUPERDRY.' },
  'Pret A Manger': { bg: '#862633', fg: '#ffffff', font: 'sans', weight: 700, upper: true },
  Jules: { bg: '#151515', fg: '#ffffff', font: 'sans', weight: 700, upper: true },
  Lindt: { bg: '#0b2240', fg: '#d9b45c', font: 'serif', weight: 700, italic: true, gilt: true },
  "Histoire d'Or": { bg: '#151515', fg: '#c9a35a', font: 'didone', upper: true, spacing: 0.12, gilt: true },
  Pandora: { bg: '#ffffff', fg: '#151515', font: 'sans', weight: 400, upper: true, spacing: 0.25 },
  'BNP Paribas': { bg: '#ffffff', fg: '#00915a', font: 'sans', weight: 700, upper: true },
  Picard: { bg: '#004b93', fg: '#ffffff', font: 'sans', weight: 700 },
  Naturalia: { bg: '#5b8f22', fg: '#ffffff', font: 'sans', weight: 700, lower: true },
  Rituals: { fg: '#151515', font: 'sans', weight: 400, spacing: 0.3, text: 'RITUALS...' },
  Sandro: { fg: '#151515', font: 'sans', weight: 500, upper: true, spacing: 0.35 },
  Maje: { fg: '#151515', font: 'sans', weight: 500, text: 'maje.' },
  'The Kooples': { fg: '#151515', font: 'sans', weight: 600, upper: true, spacing: 0.15 },
  'Zadig & Voltaire': { fg: '#151515', font: 'sans', weight: 500, spacing: 0.12, text: 'ZADIG&VOLTAIRE' },
  'Claudie Pierlot': { fg: '#151515', font: 'sans', weight: 400, upper: true, spacing: 0.2 },
  'Massimo Dutti': { fg: '#151515', font: 'serif', weight: 400, upper: true, spacing: 0.15 },
  Ikks: { fg: '#151515', font: 'sans', weight: 600, upper: true, spacing: 0.3 },
  'Comptoir des Cotonniers': { fg: '#151515', font: 'serif', weight: 400, upper: true, spacing: 0.1 },
  Intimissimi: { fg: '#151515', font: 'didone', upper: true, spacing: 0.15 },
  Calzedonia: { fg: '#151515', font: 'sans', weight: 400, upper: true, spacing: 0.25 },
  Morgan: { fg: '#151515', font: 'didone', upper: true, spacing: 0.1 },
  Printemps: { fg: '#151515', font: 'didone', upper: true, spacing: 0.1 },
};
