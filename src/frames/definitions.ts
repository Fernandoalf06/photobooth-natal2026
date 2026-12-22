import type { FrameDefinition, StripSlotMode } from '../types';

export const FRAME_DEFINITIONS: FrameDefinition[] = [
  {
    id: 'classic-red-gold',
    number: 1,
    shortcutKey: '1',
    name: 'Classic Red & Gold',
    category: 'single',
    orientation: 'landscape',
    width: 1800,
    height: 1200,
    slotCount: 1,
    description: 'Bingkai merah marun hangat dengan garis emas ganda dan daun holly Natal. Cocok untuk foto keluarga besar.',
    layoutBadge: '4R Landscape, 1 Foto Besar',
    palettePreview: ['#7B1818', '#D4A84F', '#FAF4E8'],
  },
  {
    id: 'holy-night-bethlehem',
    number: 2,
    shortcutKey: '2',
    name: 'Holy Night Bethlehem',
    category: 'single',
    orientation: 'landscape',
    width: 1800,
    height: 1200,
    slotCount: 1,
    description: 'Latar biru malam Betlehem dengan Bintang Natal dan aksen kilau emas yang khidmat.',
    layoutBadge: '4R Landscape, 1 Foto Besar',
    palettePreview: ['#132347', '#E6BE68', '#F8F4EC'],
  },
  {
    id: 'evergreen-pine-snow',
    number: 3,
    shortcutKey: '3',
    name: 'Evergreen Pine & Snow',
    category: 'single',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 1,
    description: 'Hijau cemara yang teduh berpadu kepingan salju lembut dan batas krem klasik.',
    layoutBadge: '4R Portrait, 1 Foto Besar',
    palettePreview: ['#194230', '#D7E5DE', '#D4A84F'],
  },
  {
    id: 'warm-polaroid-christmas',
    number: 4,
    shortcutKey: '4',
    name: 'Warm Polaroid Christmas',
    category: 'single',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 1,
    description: 'Gaya kartu foto Polaroid warna krem hangat dengan area tulisan tema Natal lega di bagian bawah.',
    layoutBadge: '4R Portrait, 1 Foto Besar',
    palettePreview: ['#F6F1E6', '#172B59', '#B92B27'],
  },
  {
    id: 'joyful-ornaments',
    number: 5,
    shortcutKey: '5',
    name: 'Joyful Ornaments',
    category: 'single',
    orientation: 'landscape',
    width: 1800,
    height: 1200,
    slotCount: 1,
    description: 'Nuansa sukacita dengan ornamen bola Natal gantung dan pita merah cerah.',
    layoutBadge: '4R Landscape, 1 Foto Besar',
    palettePreview: ['#FFF8EE', '#B92B27', '#1E563B'],
  },
  {
    id: 'strip-classic-festive',
    number: 6,
    shortcutKey: '6',
    name: 'Classic Festive Strip',
    category: 'strip',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 3,
    description: 'Dua strip berbingkai merah marun dan garis emas. Mendukung 6 foto berbeda atau 3 foto duplikat.',
    layoutBadge: 'Potong Tengah (6 Foto / 3 Duplikat)',
    palettePreview: ['#7D1B1B', '#DFB664', '#FFFDF8'],
  },
  {
    id: 'strip-pine-lights',
    number: 7,
    shortcutKey: '7',
    name: 'Pine & Fairy Lights Strip',
    category: 'strip',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 3,
    description: 'Strip hijau pinus dengan untaian lampu Natal keemasan. Mendukung 6 foto berbeda atau 3 foto duplikat.',
    layoutBadge: 'Potong Tengah (6 Foto / 3 Duplikat)',
    palettePreview: ['#183E2D', '#F3C969', '#FAF6EE'],
  },
  {
    id: 'strip-minimal-white-gold',
    number: 8,
    shortcutKey: '8',
    name: 'Minimalist White & Gold',
    category: 'strip',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 3,
    description: 'Desain putih gading bersih dengan tipografi navy dan garis emas tipis. Mendukung 6 foto berbeda atau 3 foto duplikat.',
    layoutBadge: 'Potong Tengah (6 Foto / 3 Duplikat)',
    palettePreview: ['#FAF7F0', '#172B59', '#C89B3C'],
  },
  {
    id: 'strip-starlight-navy',
    number: 9,
    shortcutKey: '9',
    name: 'Starlight Navy Strip',
    category: 'strip',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 4,
    description: 'Kolase berlatar biru malam berbintang. Mendukung 8 foto berbeda (4 kiri + 4 kanan) atau 4 foto duplikat.',
    layoutBadge: 'Potong Tengah (8 Foto / 4 Duplikat)',
    palettePreview: ['#142447', '#ECC96E', '#F8F6F1'],
  },
  {
    id: 'strip-candy-cane',
    number: 10,
    shortcutKey: '0',
    name: 'Candy Cane Cheer Strip',
    category: 'strip',
    orientation: 'portrait',
    width: 1200,
    height: 1800,
    slotCount: 3,
    description: 'Bingkai strip putih hangat dengan tepian motif merah-putih ceria. Mendukung 6 foto berbeda atau 3 foto duplikat.',
    layoutBadge: 'Potong Tengah (6 Foto / 3 Duplikat)',
    palettePreview: ['#B92B27', '#FFFFFF', '#1E563B'],
  },
];

export function getAllFrames(customFrames: FrameDefinition[] = []): FrameDefinition[] {
  return [...FRAME_DEFINITIONS, ...customFrames];
}

export function getFrameById(id: string, customFrames: FrameDefinition[] = []): FrameDefinition {
  return getAllFrames(customFrames).find((f) => f.id === id) || FRAME_DEFINITIONS[0];
}

export function getEffectiveSlotCount(
  frame: FrameDefinition,
  stripMode: StripSlotMode = 'independent'
): number {
  if (frame.isCustom && frame.customSlots) {
    const count = frame.customSlots.length;
    if (frame.category === 'strip' && stripMode === 'duplicate' && count >= 2 && count % 2 === 0) {
      return count / 2;
    }
    return Math.max(1, count);
  }
  if (frame.category === 'strip' && stripMode === 'independent') {
    return frame.slotCount * 2;
  }
  return frame.slotCount;
}
