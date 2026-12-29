# PixelPaint X — Editor Pixel-Art Android (Godot 4, Lengkap + Ikon)

## Fitur Baru di Versi Ini
1. **28 Ikon PNG 32×32 transparan** (`assets/icons/`) terpasang otomatis pada seluruh tombol alat, undo/redo, layer, dan bilah bawah.
2. **Magic Wand (`Wand`)**: Ketuk satu piksel untuk menyeleksi seluruh area warna yang terhubung dan mirip otomatis.
3. **Ukuran Kuas hingga 16px**: Tekan angka ukuran kuas di bilah bawah untuk membuka popup slider **`1–16 px`** lengkap dengan tombol `-` / `+`.
4. **Kuas Acak Per Pixel (`Acak`)**: Kuas semprot/scatter acak untuk tekstur batu, rumput, awan, atau shading pixel-art.
5. **Garis Melengkung dengan Point (`Kurva`)**: Tap beberapa titik di kanvas untuk membentuk kurva Bézier mulus (2, 3, 4+ point), lalu tekan **Terapkan** untuk menggambarnya ke layer aktif.
6. **Garis Seleksi dengan Point (`SelPoint`)**: Tap titik-titik untuk membuat jalur/poligon seleksi, lalu tekan **Terapkan** untuk menutup dan mengisi area seleksi.

## Pembaruan Terbaru
- **Tool `Move` (`assets/icons/move.png`)**: Geser seluruh isi layer aktif secara langsung di kanvas (dengan dukungan Undo/Redo).
- **Pixel Perfect (`PP`) ala Aseprite**: Tombol **`PP`** di bilah bawah (default aktif) otomatis menghapus sudut "L" berlebih pada kuas `1px` dan menjaga garis tetap tajam & bersih.
- **Titik & Kotak Indikator Kuas**: Saat hover maupun saat *zoom in/out* di mode kuas/garis/move, kotak ukuran kuas beserta titik warna aktif selalu terlihat tepat di piksel sasaran.
- **UI Lebih Ringkas**: Kapsul toolbar kiri diperkecil (`60px`, font `9px`) dan panel **Lapisan** diperkecil (`252px` tinggi) sehingga ruang kanvas jauh lebih luas.

## File menu unified workflow

The File menu uses Open, Save, and Save As for PNG/JPG/WebP/GIF, PSD, SVG, Aseprite, and OpenRaster (ORA). Save writes back to the current file path and extension when one is set; otherwise it opens Save As. Save As can choose PNG, PSD, Aseprite, SVG, or ORA. If the destination already exists, a centered confirmation dialog offers overwrite, save as a new suffixed file (`_new`, `_new2`, ...), or cancel.

Format fidelity varies by importer/exporter. SVG is rasterized on import and exports a pixel-rectangle SVG; Aseprite export currently represents layers as a single-frame document, not full animation timeline.
