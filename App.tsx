// Minimal reproduction: players made with createAudioPlayer() are never deallocated on iOS after remove() and release().
// Each return to the foreground creates 11 new players and disposes of the previous 11 with remove() + release().
// Count the native objects with `heap <pid> | grep -E " AudioPlayer|AVPlayerInternal"` and threads with `ps -M -p <pid>`.
import { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

const SOURCE = require('./assets/beep.wav');
const COUNT = 11;

export default function App() {
  const players = useRef<AudioPlayer[]>([]);
  const [created, setCreated] = useState(0);
  const [disposed, setDisposed] = useState(0);
  useEffect(() => {
    const create = () => {
      for (let i = 0; i < COUNT; i++) players.current.push(createAudioPlayer(SOURCE, { updateInterval: 250, keepAudioSessionActive: true }));
      setCreated((n) => n + COUNT);
    };
    const dispose = () => {
      const count = players.current.length;
      for (const player of players.current) {
        player.pause();
        player.remove();
        player.release();
      }
      players.current = [];
      setDisposed((n) => n + count);
    };
    void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false });
    create();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') { if (players.current.length === 0) create(); }
      else if (players.current.length > 0) dispose();
    });
    return () => subscription.remove();
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Text>created {created}, disposed with remove() + release() {disposed}</Text>
    </View>
  );
}
