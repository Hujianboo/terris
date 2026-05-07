import Phaser from "phaser";
import { TetrisScene } from "./scenes/TetrisScene";
import "./styles.css";

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: "app",
  width: 960,
  height: 720,
  backgroundColor: "#121418",
  pixelArt: false,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [TetrisScene],
};

new Phaser.Game(config);
