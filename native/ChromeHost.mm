// Chrome launches this small, one-shot process for a menu click or a permitted selection.
// Keep the selection out of URLs, process arguments, the clipboard and logs.
#import <AppKit/AppKit.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

static NSString *deliver(NSData *message, BOOL passive) {
    NSString *testing = NSProcessInfo.processInfo.environment[@"LINGORA_CHROME_TEST_DIR"];
    NSString *folder = testing ?: [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/Lingora"];
    NSString *path = [folder stringByAppendingPathComponent:@"chrome.sock"];
    struct sockaddr_un addr = {};
    addr.sun_family = AF_UNIX;
    if (![path getFileSystemRepresentation:addr.sun_path maxLength:sizeof(addr.sun_path)]) return @"offline";
    for (int attempt = 0; attempt < 80; ++attempt) {
        int fd = socket(AF_UNIX, SOCK_STREAM, 0);
        if (fd == -1) break;
        if (connect(fd, (sockaddr *)&addr, sizeof(addr)) == 0) {
            struct timeval timeout = {3,0};
            setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, sizeof(timeout));
            setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &timeout, sizeof(timeout));
            int flag = 1;
            setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &flag, sizeof(flag));
            const char *bytes = (const char *)message.bytes;
            NSUInteger offset = 0;
            while (offset < message.length) {
                ssize_t sent = write(fd, bytes + offset, message.length - offset);
                if (sent <= 0) { close(fd); return @"offline"; }
                offset += sent;
            }
            shutdown(fd, SHUT_WR);
            char result = 0;
            ssize_t readCount = read(fd, &result, 1);
            close(fd);
            if (readCount != 1) return @"offline";
            return result == '1' ? @"ok" : result == '0' ? @"disabled" : @"invalid";
        }
        close(fd);
        if (testing || passive) break;
        if (attempt == 0) {
            // This executable lives at Lingora.app/Contents/Helpers/LingoraChrome.
            NSURL *app = [NSURL fileURLWithPath:NSProcessInfo.processInfo.arguments.firstObject];
            for (int i=0; i<3; ++i) app = app.URLByDeletingLastPathComponent;
            if (![app.lastPathComponent isEqual:@"Lingora.app"]) break;
            NSWorkspaceOpenConfiguration *config = NSWorkspaceOpenConfiguration.configuration;
            config.activates = NO;
            config.arguments = @[@"--chrome-selection"];
            [NSWorkspace.sharedWorkspace openApplicationAtURL:app configuration:config completionHandler:nil];
        }
        usleep(100000);
    }
    return @"offline";
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc < 2 || strcmp(argv[1], "chrome-extension://ilkfgdfaidggfihbkfkcekfoconhimol/")) return 1;
        uint32_t size;
        if (fread(&size, 4, 1, stdin) != 1 || !size || size > 65536) return 1;
        NSMutableData *data = [NSMutableData dataWithLength:size];
        if (fread(data.mutableBytes, 1, size, stdin) != size) return 1;
        id input = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        if (![input isKindOfClass:NSDictionary.class]) return 1;
        // A separate field ensures older helpers ignore passive selections.
        BOOL passive = input[@"selection"] != nil;
        NSString *text = passive ? input[@"selection"] : input[@"text"];
        NSString *status = @"invalid";
        if ([text isKindOfClass:NSString.class] && text.length && text.length <= 5000)
        {
            NSMutableData *message = [NSMutableData dataWithBytes:(passive ? "\x01" : "\x02") length:1];
            [message appendData:[text dataUsingEncoding:NSUTF8StringEncoding]];
            status = deliver(message, passive);
        }
        NSData *reply = [NSJSONSerialization dataWithJSONObject:@{@"status":status} options:0 error:nil];
        uint32_t length = (uint32_t)reply.length;
        fwrite(&length, 4, 1, stdout);
        fwrite(reply.bytes, 1, length, stdout);
    }
    return 0;
}
