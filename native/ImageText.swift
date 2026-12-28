import Foundation
import ImageIO
import Vision

// One image per process. Downsample before recognition and apply EXIF orientation.
let data = FileHandle.standardInput.readDataToEndOfFile()
guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { exit(2) }

func thumbnail(_ size: Int) -> CGImage? {
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: size
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
}

guard let image = thumbnail(3072), let preview = thumbnail(144) else { exit(2) }
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
request.usesLanguageCorrection = true
do {
    // An empty OCR result can still be useful for a visual question.
    try? VNImageRequestHandler(cgImage: image).perform([request])
    let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
    let text = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
    let regions = (request.results ?? []).map { observation in
        let box = observation.boundingBox
        let score = observation.topCandidates(1).first?.confidence ?? 0
        return ["x": Double(box.minX), "y": Double(box.minY), "w": Double(box.width),
                "h": Double(box.height), "confidence": Double(score)]
    }
    guard text.utf16.count <= 5000 else { exit(4) }

    let png = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(png, "public.png" as CFString, 1, nil)
    else { exit(5) }
    CGImageDestinationAddImage(destination, preview, nil)
    guard CGImageDestinationFinalize(destination) else { exit(5) }
    // Re-encode pixels only, without the source filename, location or EXIF data.
    let jpeg = NSMutableData()
    guard let upload = CGImageDestinationCreateWithData(jpeg, "public.jpeg" as CFString, 1, nil)
    else { exit(5) }
    CGImageDestinationAddImage(upload, image, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
    guard CGImageDestinationFinalize(upload) else { exit(5) }
    let reply: [String: Any] = ["text": text, "thumbnail": png.base64EncodedString(),
                                "regions": regions, "jpeg": jpeg.base64EncodedString()]
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: reply))
} catch {
    exit(5)
}
