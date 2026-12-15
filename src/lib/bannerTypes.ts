/** Pure banner configuration types shared by the schedule logic and the UI
 *  modal. Kept out of the TSX component so node/worker code can import them
 *  without pulling React/UI modules into its module graph. */

export type BannerType = 'NOTE' | 'BREAK';
export type BannerPosition = 'top' | 'middle' | 'bottom';
export type BannerSplitMethod = 'ribbons' | 'duration' | 'pages';

export interface AddBannerConfig {
  type: BannerType;
  label?: string;
  minutes: number;
  position: BannerPosition;
  splitMethod: BannerSplitMethod;
  splitTarget?: number;
  noteColor?: string;
  noteTextColor?: string;
}
