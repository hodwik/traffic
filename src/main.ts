import Phaser from 'phaser';
import { gameConfig } from './config/GameConfig';

window.addEventListener('load', () => {
  const game = new Phaser.Game(gameConfig);

  console.log('Motors game initialized!');
  console.log('Version: Phaser', Phaser.VERSION);
});
