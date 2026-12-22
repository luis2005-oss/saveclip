const { withAppBuildGradle } = require('@expo/config-plugins');

const stagingDirectory = 'buildStagingDirectory = file("D:/c")';

function findBlock(source, declaration, start = 0, end = source.length) {
  const match = declaration.exec(source.slice(start, end));
  if (!match) return null;

  const declarationStart = start + match.index;
  const openingBrace = source.indexOf('{', declarationStart);
  if (openingBrace < 0 || openingBrace >= end) return null;

  let depth = 0;
  let state = 'code';
  for (let index = openingBrace; index < end; index += 1) {
    const character = source[index];
    const nextCharacter = source[index + 1];

    if (state === 'line-comment') {
      if (character === '\n') state = 'code';
      continue;
    }
    if (state === 'block-comment') {
      if (character === '*' && nextCharacter === '/') {
        state = 'code';
        index += 1;
      }
      continue;
    }
    if (state === 'single-quote' || state === 'double-quote') {
      if (character === '\\') {
        index += 1;
      } else if (
        (state === 'single-quote' && character === "'") ||
        (state === 'double-quote' && character === '"')
      ) {
        state = 'code';
      }
      continue;
    }
    if (character === '/' && nextCharacter === '/') {
      state = 'line-comment';
      index += 1;
    } else if (character === '/' && nextCharacter === '*') {
      state = 'block-comment';
      index += 1;
    } else if (character === "'") {
      state = 'single-quote';
    } else if (character === '"') {
      state = 'double-quote';
    } else if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) return { start: openingBrace, end: index };
    }
  }

  return null;
}

function addStagingDirectory(contents) {
  const androidBlock = findBlock(contents, /\bandroid\s*\{/);
  if (!androidBlock) {
    throw new Error('Could not find the android block in android/app/build.gradle');
  }

  const androidEnd = androidBlock.end;
  const nativeBlock = findBlock(
    contents,
    /\bexternalNativeBuild\s*\{/g,
    androidBlock.start,
    androidEnd,
  );
  const targetBlock = nativeBlock
    ? findBlock(contents, /\bcmake\s*\{/g, nativeBlock.start, nativeBlock.end)
    : null;

  if (targetBlock) {
    const body = contents.slice(targetBlock.start + 1, targetBlock.end);
    const propertyPattern = /^[ \t]*buildStagingDirectory\s*=.*$/m;
    if (propertyPattern.test(body)) {
      return (
        contents.slice(0, targetBlock.start + 1) +
        body.replace(propertyPattern, `            ${stagingDirectory}`) +
        contents.slice(targetBlock.end)
      );
    }
    return (
      contents.slice(0, targetBlock.end) +
      `\n            ${stagingDirectory}\n        ` +
      contents.slice(targetBlock.end)
    );
  }

  if (nativeBlock) {
    return (
      contents.slice(0, nativeBlock.end) +
      `\n        cmake {\n            ${stagingDirectory}\n        }\n    ` +
      contents.slice(nativeBlock.end)
    );
  }

  return (
    contents.slice(0, androidBlock.start + 1) +
    `\n    externalNativeBuild {\n        cmake {\n            ${stagingDirectory}\n        }\n    }\n` +
    contents.slice(androidBlock.start + 1)
  );
}

module.exports = (config) => {
  if (process.platform !== 'win32') return config;
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      throw new Error('withShortCmakePath requires a Groovy android/app/build.gradle');
    }
    config.modResults.contents = addStagingDirectory(config.modResults.contents);
    return config;
  });
};
