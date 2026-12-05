import('./dist/src/server.js').catch((error) => {
  console.error('Failed to load the VelvetFocus API:', error);
  process.exitCode = 1;
});
