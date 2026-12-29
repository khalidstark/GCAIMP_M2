import { component5Api, type Session } from '../api/component5';
import { faceStoreKey, type FaceKey } from '../components/personal/faces';
import { writeStore } from './store';

/** Draws the chosen character into a PNG, so everyone else sees it as a normal profile picture. */
export async function toPicture(svg: SVGSVGElement, face: FaceKey): Promise<File> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute('class');
  copy.removeAttribute('style');
  copy.setAttribute('width', '512');
  copy.setAttribute('height', '512');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    canvas.getContext('2d')?.drawImage(image, 0, 0, 512, 512);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) throw new Error('The picture could not be drawn.');
    return new File([blob], `${face}.png`, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Saves the drawing as a normal picture, and remembers it here so it stays alive on this device. */
export async function saveFace(session: Session, drawing: Promise<File>, face: FaceKey): Promise<Session> {
  const result = await component5Api.uploadProfilePicture(await drawing);
  writeStore(faceStoreKey(session.universityIdNo), { face, url: result.profilePictureUrl });
  return { ...session, profilePictureUrl: result.profilePictureUrl };
}
