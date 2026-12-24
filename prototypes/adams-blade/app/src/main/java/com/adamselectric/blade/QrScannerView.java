package com.adamselectric.blade;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.hardware.Camera;
import android.util.AttributeSet;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.widget.FrameLayout;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * In-app QR scanner: Camera1 preview + QRCodeReader on every frame.
 * TRY_HARDER + center crop tuned for the Blade's fixed-focus camera.
 */
public final class QrScannerView extends FrameLayout
        implements SurfaceHolder.Callback, Camera.PreviewCallback {
    public interface Listener { void onQr(String text); }

    private final SurfaceView preview = new SurfaceView(getContext());
    private final ExecutorService decoder = Executors.newSingleThreadExecutor();
    private final QRCodeReader reader = new QRCodeReader();
    private final Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
    private Camera camera;
    private Listener listener;
    private volatile boolean running;
    private volatile boolean decoding;

    public QrScannerView(Context context, AttributeSet attrs) {
        super(context, attrs);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.POSSIBLE_FORMATS,
                java.util.Collections.singletonList(BarcodeFormat.QR_CODE));
        addView(preview, new LayoutParams(
                LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        View reticle = new View(getContext()) {
            @Override protected void onDraw(Canvas c) {
                int side = (int) (Math.min(getWidth(), getHeight()) * 0.6);
                int left = (getWidth() - side) / 2, top = (getHeight() - side) / 2;
                int right = left + side, bottom = top + side;
                Paint dim = new Paint();
                dim.setColor(Color.BLACK);
                dim.setAlpha(90);
                c.drawRect(0, 0, getWidth(), top, dim);
                c.drawRect(0, bottom, getWidth(), getHeight(), dim);
                c.drawRect(0, top, left, bottom, dim);
                c.drawRect(right, top, getWidth(), bottom, dim);
                Paint p = new Paint();
                p.setColor(Color.GREEN);
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(8);
                int t = side / 5;
                c.drawLines(new float[]{
                        left, top + t, left, top, left, top, left + t, top,
                        right - t, top, right, top, right, top, right, top + t,
                        left, bottom - t, left, bottom, left, bottom, left + t, bottom,
                        right - t, bottom, right, bottom, right, bottom, right, bottom - t}, p);
            }
        };
        addView(reticle);
        preview.getHolder().addCallback(this);
    }

    public void start(Listener l) {
        listener = l;
    }

    private void openCamera() {
        try {
            camera = Camera.open(0);
            Camera.Parameters p = camera.getParameters();
            List<String> focus = p.getSupportedFocusModes();
            if (focus.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO)) {
                p.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_VIDEO);
            }
            Camera.Size best = p.getPreviewSize();
            for (Camera.Size s : p.getSupportedPreviewSizes()) {
                if (Math.abs(s.width - 640) < Math.abs(best.width - 640)) best = s;
            }
            p.setPreviewSize(best.width, best.height);
            camera.setParameters(p);
            Camera.CameraInfo info = new Camera.CameraInfo();
            Camera.getCameraInfo(0, info);
            camera.setDisplayOrientation(info.orientation);
            camera.setPreviewDisplay(preview.getHolder());
            camera.startPreview();
            running = true;
            camera.setOneShotPreviewCallback(this);
        } catch (Exception e) {
            camera = null;
        }
    }

    public void stopCamera() {
        running = false;
        if (camera == null) return;
        try { camera.stopPreview(); camera.release(); } catch (Exception ignored) { }
        camera = null;
    }

    @Override public void surfaceCreated(SurfaceHolder h) { openCamera(); }
    @Override public void surfaceChanged(SurfaceHolder h, int f, int w, int ht) { }
    @Override public void surfaceDestroyed(SurfaceHolder h) { stopCamera(); }

    @Override public void onPreviewFrame(byte[] data, Camera cam) {
        if (!running || decoding) return;
        decoding = true;
        Camera.Size size = cam.getParameters().getPreviewSize();
        decoder.execute(() -> {
            try {
                PlanarYUVLuminanceSource src = new PlanarYUVLuminanceSource(
                        data, size.width, size.height,
                        0, 0, size.width, size.height, false);
                Result r = reader.decode(
                        new BinaryBitmap(new HybridBinarizer(src)), hints);
                if (r != null && listener != null) {
                    post(() -> listener.onQr(r.getText()));
                    return;
                }
            } catch (Exception ignored) { }
            finally { decoding = false; }
            if (running && camera != null) {
                try { camera.setOneShotPreviewCallback(this); }
                catch (Exception ignored) { }
            }
        });
    }
}
