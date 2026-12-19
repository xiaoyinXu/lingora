import AppKit
let dir = CommandLine.arguments[1]
for size in [16,32,128,256,512] {
    for scale in [1,2] {
        let n = size * scale
        let image = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:n, pixelsHigh:n,
            bitsPerSample:8, samplesPerPixel:4, hasAlpha:true, isPlanar:false,
            colorSpaceName:.deviceRGB, bytesPerRow:0, bitsPerPixel:0)!
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)
        let ctx = NSGraphicsContext.current!.cgContext
        ctx.scaleBy(x:CGFloat(n)/44, y:CGFloat(n)/44)
        ctx.translateBy(x:4,y:40)
        ctx.scaleBy(x:1,y:-1)
        NSColor(srgbRed:0.094,green:0.475,blue:0.404,alpha:1).setFill()
        NSBezierPath(roundedRect:NSRect(x:0,y:0,width:36,height:36),xRadius:8,yRadius:8).fill()
        NSColor(srgbRed:1,green:0.8,blue:0.54,alpha:1).setFill()
        ctx.fillEllipse(in:CGRect(x:19,y:6,width:7,height:7))
        ctx.setFillColor(NSColor.white.cgColor)
        ctx.move(to:CGPoint(x:5,y:22))
        ctx.addQuadCurve(to:CGPoint(x:16,y:9),control:CGPoint(x:12,y:20))
        ctx.addQuadCurve(to:CGPoint(x:29,y:20),control:CGPoint(x:18,y:18))
        ctx.addQuadCurve(to:CGPoint(x:12,y:23),control:CGPoint(x:16,y:18))
        ctx.fillPath()
        ctx.move(to:CGPoint(x:6,y:26))
        ctx.addCurve(to:CGPoint(x:30,y:24),control1:CGPoint(x:14,y:31),control2:CGPoint(x:19,y:20))
        ctx.setLineWidth(2.3)
        ctx.setLineCap(.round)
        ctx.setStrokeColor(NSColor.white.cgColor)
        ctx.strokePath()
        let suffix = scale == 2 ? "@2x":""
        let path = "\(dir)/icon_\(size)x\(size)\(suffix).png"
        try image.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:path))
    }
}
