export class PreviewPresentationSlideDraftDto {
  slideId!: number;
  body!: string;
  projectId?: number;
}

export class PreviewPresentationSlideDraftResponseDto {
  html!: string;
}

export class VisibleProjectOptionDto {
  id!: number;
  name!: string;
}
