import * as path from 'node:path';

export function folderMetadataName(packagePath: string, filePath: string, directory: string, suffix: string): string {
  const segments = path.relative(packagePath, filePath).split(path.sep);
  const index = segments.indexOf(directory);
  if (index < 0 || !filePath.endsWith(suffix)) throw new Error('Expected folder metadata directory and suffix');
  return segments
    .slice(index + 1)
    .join('/')
    .slice(0, -suffix.length);
}
