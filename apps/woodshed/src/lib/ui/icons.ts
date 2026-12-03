// #175: the symbols of the app (WsIcons of style.dart) as our own SVG paths on a 24 × 24 grid: `stroke` paths are
// drawn as lines, `fill` paths filled. No icon font, no foreign artwork.

export interface IconShape {
  readonly stroke?: readonly string[];
  readonly fill?: readonly string[];
  /** A short number inside the symbol (the 15 of «15 s back»), as in the symbols of Flutter's icon font. */
  readonly label?: string;
}

const chevron = (d: string): IconShape => ({ stroke: [d] });

export const icons = {
  play: { fill: ['M7 4.5v15l12.5-7.5z'] },
  pause: { fill: ['M6.5 4.5h4v15h-4z', 'M13.5 4.5h4v15h-4z'] },
  stop: { fill: ['M6 6h12v12H6z'] },
  backwardEnd: { fill: ['M18.5 5v14L8 12z', 'M5.5 5h2.5v14H5.5z'] },
  forwardEnd: { fill: ['M5.5 5v14L16 12z', 'M16 5h2.5v14H16z'] },
  back15: { stroke: ['M4.5 12a7.5 7.5 0 1 0 2.2-5.3', 'M4 3.5v4h4'], fill: [], label: '15' },
  forward15: { stroke: ['M19.5 12a7.5 7.5 0 1 1-2.2-5.3', 'M20 3.5v4h-4'], label: '15' },
  speakerOff: { stroke: ['M4 9.5h3.5L12 5.5v13l-4.5-4H4z', 'M16 9.5l5 5', 'M21 9.5l-5 5'] },
  speaker1: { stroke: ['M4 9.5h3.5L12 5.5v13l-4.5-4H4z', 'M15.5 10a3 3 0 0 1 0 4'] },
  speaker2: { stroke: ['M4 9.5h3.5L12 5.5v13l-4.5-4H4z', 'M15.5 10a3 3 0 0 1 0 4', 'M18 7.5a6.5 6.5 0 0 1 0 9'] },
  speaker3: {
    stroke: [
      'M4 9.5h3.5L12 5.5v13l-4.5-4H4z',
      'M15.5 10a3 3 0 0 1 0 4',
      'M18 7.5a6.5 6.5 0 0 1 0 9',
      'M20.3 5.2a9.8 9.8 0 0 1 0 13.6',
    ],
  },
  repeat: { stroke: ['M4 11V9a3 3 0 0 1 3-3h12', 'M16 3l3 3-3 3', 'M20 13v2a3 3 0 0 1-3 3H5', 'M8 21l-3-3 3-3'] },
  repeatOne: {
    stroke: ['M4 11V9a3 3 0 0 1 3-3h12', 'M16 3l3 3-3 3', 'M20 13v2a3 3 0 0 1-3 3H5', 'M8 21l-3-3 3-3', 'M12 10v4'],
  },
  shuffle: { stroke: ['M3 7h4l10 10h4', 'M18 14l3 3-3 3', 'M3 17h4l3-3', 'M14 10l3-3h4', 'M18 4l3 3-3 3'] },
  musicNote: {
    stroke: ['M9 18V5l11-2v13'],
    fill: ['M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', 'M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z'],
  },
  musicNoteList: {
    stroke: ['M3 6h10', 'M3 11h10', 'M3 16h6', 'M17 17V5l4-1'],
    fill: ['M17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z'],
  },
  search: { stroke: ['M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13z', 'M15.5 15.5L20 20'] },
  leftRight: { stroke: ['M4 12h16', 'M7 9l-3 3 3 3', 'M17 9l3 3-3 3'] },
  metronome: { stroke: ['M9 3h6l4 18H5z', 'M5.8 17.5h12.4', 'M12 15l5-9'] },
  timer: { stroke: ['M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M12 9v4l2.5 2', 'M10 2h4'] },
  folder: {
    stroke: [
      'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z',
    ],
  },
  tray: { stroke: ['M3 13l3-8h12l3 8v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z', 'M3 13h5l1.5 2.5h5L16 13h5'] },
  add: { stroke: ['M12 5v14', 'M5 12h14'] },
  remove: { stroke: ['M5 12h14'] },
  pencil: { stroke: ['M4 20l1-4L16 5l3 3L8 19z', 'M14 7l3 3'] },
  scissors: {
    stroke: [
      'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
      'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
      'M8.5 7.5L20 18',
      'M8.5 16.5L20 6',
    ],
  },
  trash: { stroke: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'] },
  chevronDown: chevron('M6 9l6 6 6-6'),
  chevronRight: chevron('M9 6l6 6-6 6'),
  chevronLeft: chevron('M15 6l-6 6 6 6'),
  ellipsis: {
    fill: [
      'M5 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
      'M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
      'M19 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
    ],
  },
  sidebar: { stroke: ['M3.5 5h17v14h-17z', 'M9.5 5v14', 'M5.5 8.5h2', 'M5.5 11.5h2'] },
  slider: { stroke: ['M4 7h16', 'M4 12h16', 'M4 17h16'], fill: ['M9 5h2v4H9z', 'M14 10h2v4h-2z', 'M7 15h2v4H7z'] },
  close: { stroke: ['M6 6l12 12', 'M18 6L6 18'] },
  circle: { stroke: ['M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17z'] },
  checkCircle: { fill: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zm-1.2-5.2l6-6-1.4-1.4-4.6 4.6-2.2-2.2-1.4 1.4z'] },
  cloud: { stroke: ['M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.6 9 4.5 4.5 0 0 0 7 18z'] },
  mic: { stroke: ['M9.5 4.5a2.5 2.5 0 0 1 5 0v6a2.5 2.5 0 0 1-5 0z', 'M6 10.5a6 6 0 0 0 12 0', 'M12 16.5V20'] },
  laptop: { stroke: ['M5 6h14v9H5z', 'M2.5 18.5h19'] },
  phone: { stroke: ['M7.5 3h9v18h-9z', 'M11 18h2'] },
  share: { stroke: ['M12 3v12', 'M8 7l4-4 4 4', 'M6 11H5v10h14V11h-1'] },
  sort: { stroke: ['M7 4v16', 'M4 17l3 3 3-3', 'M17 20V4', 'M14 7l3-3 3 3'] },
  warning: { stroke: ['M12 4l9 16H3z', 'M12 10v4.5', 'M12 17v.5'] },
  speedometer: { stroke: ['M3.5 16a8.5 8.5 0 1 1 17 0', 'M12 16l4-5.5', 'M6 16h1.5', 'M16.5 16H18'] },
  record: { fill: ['M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z'] },
} as const satisfies Record<string, IconShape>;

export type IconName = keyof typeof icons;
