# J-Dog

The four numbered files form the original 44,217,156-byte USDZ. The viewer's info panel offers it as a single download. To restore it from this directory on macOS or Linux, run

```sh
cat J-Dog.usdz.00[1-4] > J-Dog.usdz
shasum -a 256 J-Dog.usdz
```

SHA-256 is `b35dec6108c1251f2807e6fd7f457d8016ea7a0ac991b7f4c734149dd71c1ea9`.

## WebGL assets

The first part ends just before Face.png. The viewer loads the original Face, Crown and Neck PNGs from parts 002 through 004. The offsets in anatomy/scan.js are specific to this USDZ.

J-Dog.mesh is a gzip-compressed WebGL copy of /JR/Head. It retains all 356,370 triangles, float32 positions in metres, normals and UVs. The 178,187 source points expand to 190,348 vertices because WebGL needs separate vertex indices wherever UV coordinates differ.

Each of the three material batches contains these little-endian arrays in order.

| Attribute | Storage |
| --- | --- |
| Vertex and index counts | Two uint32 values, n and m |
| Positions | 3n float32 |
| Normals | 3n float32 |
| UV coordinates | 2n float32 |
| Directional occlusion | 4n uint8 |
| Triangle indices | m uint32, delta coded modulo 2^32 |

The eye projection uses the actual face mesh and texture at load time. Portrait keeps the original eye pixels. Vision uses each eye's own visible iris to complete the portion hidden by the eyelid. The internal globes and surrounding orbital structures are fitted illustrations.
