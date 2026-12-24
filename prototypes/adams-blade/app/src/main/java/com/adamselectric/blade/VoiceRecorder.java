package com.adamselectric.blade;

import android.annotation.SuppressLint;
import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Records 16 kHz mono PCM for dictation and returns it as a WAV file.
 * Stops by itself at MAX_SECONDS, the server's upload limit.
 */
final class VoiceRecorder {
    static final int MAX_SECONDS = 60;
    private static final int RATE = 16000;
    private final ByteArrayOutputStream pcm = new ByteArrayOutputStream();
    private AudioRecord record;
    private Thread reader;
    private volatile boolean running;

    /** False when the microphone is unavailable (e.g. another app holds it). The caller checks RECORD_AUDIO. */
    @SuppressLint("MissingPermission")
    boolean start() {
        try {
            int min = AudioRecord.getMinBufferSize(
                    RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (min <= 0) return false;
            record = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE,
                    AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, min * 4);
            if (record.getState() != AudioRecord.STATE_INITIALIZED) {
                record.release();
                record = null;
                return false;
            }
            record.startRecording();
        } catch (Exception denied) {
            record = null;
            return false;
        }
        running = true;
        reader = new Thread(() -> {
            byte[] buf = new byte[3200];
            int limit = RATE * 2 * MAX_SECONDS;
            while (running && pcm.size() < limit) {
                int n = record.read(buf, 0, buf.length);
                if (n <= 0) break;
                synchronized (pcm) { pcm.write(buf, 0, n); }
            }
            running = false;
        });
        reader.start();
        return true;
    }

    boolean running() { return running; }

    int seconds() { return pcm.size() / (RATE * 2); }

    /** Stops and returns the recording, or null if nothing was captured. */
    byte[] stop() {
        running = false;
        try { if (reader != null) reader.join(1000); } catch (InterruptedException ignored) { }
        if (record != null) {
            try { record.stop(); } catch (Exception ignored) { }
            record.release();
            record = null;
        }
        byte[] data;
        synchronized (pcm) { data = pcm.toByteArray(); }
        if (data.length < RATE / 2) return null;
        ByteBuffer wav = ByteBuffer.allocate(44 + data.length).order(ByteOrder.LITTLE_ENDIAN);
        wav.put("RIFF".getBytes()).putInt(36 + data.length).put("WAVE".getBytes());
        wav.put("fmt ".getBytes()).putInt(16).putShort((short) 1).putShort((short) 1);
        wav.putInt(RATE).putInt(RATE * 2).putShort((short) 2).putShort((short) 16);
        wav.put("data".getBytes()).putInt(data.length).put(data);
        return wav.array();
    }
}
