#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
#include <node_api.h>

// AppKit delivers these callbacks on the main thread. Queue only the latest
// gesture, and defer AX until the delay, permission and exclusions are checked.
static id monitor, deactivate;
static NSDictionary *pending;
static CGPoint start;
static BOOL tracking = NO, enabled = NO, chinese = NO;
static int generation = 0;

static NSDictionary *source(NSString *kind) {
    NSRunningApplication *app = NSWorkspace.sharedWorkspace.frontmostApplication;
    NSPoint p = NSEvent.mouseLocation;
    CGFloat top = NSScreen.screens.firstObject.frame.size.height;
    return @{@"kind":kind, @"pid":@(app.processIdentifier), @"name":app.localizedName ?: @"",
             @"bundle":app.bundleIdentifier ?: @"", @"x":@(p.x), @"y":@(top-p.y)};
}

@interface LingoraService : NSObject
@end
@implementation LingoraService
- (void)lingoraSelection:(NSPasteboard *)board userData:(NSString *)unused error:(NSString **)error {
    if (!enabled) {
        if (error) *error=chinese ? @"请先在 Lingora 设置中启用划词助手。" : @"Enable Selection in Lingora settings first.";
        return;
    }
    NSString *text=[board stringForType:NSPasteboardTypeString];
    if (!text.length || text.length>5000) {
        if (error) *error=chinese ? @"请选择 1 到 5000 个字符。" : @"Select between 1 and 5,000 characters.";
        return;
    }
    NSMutableDictionary *event=[source(@"service") mutableCopy];
    event[@"text"]=text;
    ++generation;
    pending=event;
}
@end
static LingoraService *provider;

static id attribute(AXUIElementRef element, CFStringRef key) {
    CFTypeRef value=NULL;
    if (!element || AXUIElementCopyAttributeValue(element,key,&value)!=kAXErrorSuccess) return nil;
    return CFBridgingRelease(value);
}

static BOOL protectedField(AXUIElementRef element) {
    id flag = attribute(element, CFSTR("AXProtectedContent"));
    return [attribute(element, kAXSubroleAttribute) isEqual:@"AXSecureTextField"] ||
           ([flag respondsToSelector:@selector(boolValue)] && [flag boolValue]);
}

// A browser may expose the document selection on AXWebArea as a text
// marker range instead of exposing AXSelectedText on the hit-tested node.
static NSString *documentSelection(AXUIElementRef element) {
    id range = attribute(element, CFSTR("AXSelectedTextMarkerRange"));
    if (!range) return nil;
    CFTypeRef text = NULL;
    if (AXUIElementCopyParameterizedAttributeValue(element, CFSTR("AXStringForTextMarkerRange"),
            (__bridge CFTypeRef)range, &text) != kAXErrorSuccess) return nil;
    id value = CFBridgingRelease(text);
    return [value isKindOfClass:NSString.class] ? value : nil;
}

static NSString *readSelection(pid_t pid, CGPoint point) {
    if (pid<=0 || pid==getpid() || !AXIsProcessTrusted()) return nil;
    AXUIElementRef app=AXUIElementCreateApplication(pid);
    AXUIElementSetMessagingTimeout(app,0.25);
    id focused=attribute(app,kAXFocusedUIElementAttribute);
    AXUIElementRef hit=NULL;
    AXUIElementCopyElementAtPosition(app,point.x,point.y,&hit);
    id underPointer=CFBridgingRelease(hit);
    CFRelease(app);
    NSArray *nodes=@[focused ?: NSNull.null,underPointer ?: NSNull.null];
    for(id object in nodes) {
        if (object==NSNull.null) continue;
        AXUIElementRef element=(__bridge AXUIElementRef)object;
        if (CFGetTypeID(element)!=AXUIElementGetTypeID()) continue;
        AXUIElementSetMessagingTimeout(element,0.25);
        if (protectedField(element)) return nil;
    }
    for(id object in nodes) {
        if(object==NSNull.null)continue;
        AXUIElementRef element=(__bridge AXUIElementRef)object;
        if(CFGetTypeID(element)!=AXUIElementGetTypeID())continue;
        id selection=attribute(element,kAXSelectedTextAttribute);
        if([selection isKindOfClass:NSString.class] && [selection length])
            return [selection length]<=5000 ? selection : nil;
    }
    for (id object in nodes) {
        id current = object;
        for (int depth=0; current && depth<10; ++depth) {
            AXUIElementRef element=(__bridge AXUIElementRef)current;
            if (current == NSNull.null || CFGetTypeID(element)!=AXUIElementGetTypeID()) break;
            AXUIElementSetMessagingTimeout(element,0.2);
            if (protectedField(element)) return nil;
            if ([attribute(element,kAXRoleAttribute) isEqual:@"AXWebArea"]) {
                NSString *text = documentSelection(element);
                if (text.length) return text.length <= 5000 ? text : nil;
                break;
            }
            current=attribute(element,kAXParentAttribute);
        }
    }
    return nil;
}

static napi_value json(napi_env env, NSDictionary *value) {
    napi_value result;
    if(!value){napi_get_null(env,&result);return result;}
    NSData *data=[NSJSONSerialization dataWithJSONObject:value options:0 error:nil];
    napi_create_string_utf8(env,(const char *)data.bytes,data.length,&result);
    return result;
}

static napi_value configure(napi_env env,napi_callback_info info) {
    size_t n=4; napi_value args[4]; bool on=false,watch=false,test=false,zh=false;
    napi_get_cb_info(env,info,&n,args,NULL,NULL);
    if(n>=1)napi_get_value_bool(env,args[0],&on);
    if(n>=2)napi_get_value_bool(env,args[1],&watch);
    if(n>=3)napi_get_value_bool(env,args[2],&test);
    if(n>=4)napi_get_value_bool(env,args[3],&zh);
    chinese=zh;
    if(!provider) {
        provider=[LingoraService new];
        NSApp.servicesProvider=provider;
    }
    enabled=on; ++generation; pending=nil; tracking=NO;
    if(monitor){[NSEvent removeMonitor:monitor];monitor=nil;}
    if(deactivate){[NSWorkspace.sharedWorkspace.notificationCenter removeObserver:deactivate];deactivate=nil;}
    if(on && !test) {
        deactivate=[NSWorkspace.sharedWorkspace.notificationCenter addObserverForName:NSWorkspaceDidActivateApplicationNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:^(NSNotification *note){
            NSRunningApplication *active = note.userInfo[NSWorkspaceApplicationKey];
            if (active.processIdentifier == getpid()) return;
            ++generation;
            tracking=NO;
            if (![pending[@"kind"] isEqual:@"service"]) pending=@{@"kind":@"dismiss"};
        }];
        NSEventMask mask=NSEventMaskLeftMouseDown|NSEventMaskRightMouseDown|NSEventMaskOtherMouseDown|NSEventMaskScrollWheel;
        if(watch)mask|=NSEventMaskLeftMouseUp;
        monitor=[NSEvent addGlobalMonitorForEventsMatchingMask:mask handler:^(NSEvent *event){
            ++generation;
            if(event.type==NSEventTypeScrollWheel) {
                tracking=NO;
                // Momentum scrolling must not replace an explicit click or service
                // request queued between two polls.
                NSString *kind=pending[@"kind"];
                if(![kind isEqual:@"dismiss"] && ![kind isEqual:@"service"])
                    pending=@{@"kind":@"scroll"};
                return;
            }
            NSPoint p=NSEvent.mouseLocation;
            if(event.type==NSEventTypeLeftMouseUp) {
                if(tracking && (event.clickCount>=2 || hypot(p.x-start.x,p.y-start.y)>3))
                    pending=source(@"gesture");
                tracking=NO;
            } else {
                tracking=event.type==NSEventTypeLeftMouseDown;
                start=p;
                pending=@{@"kind":@"dismiss"};
            }
        }];
    }
    return json(env,nil);
}

static napi_value poll(napi_env env,napi_callback_info info) {
    NSDictionary *event=pending;pending=nil;
    return json(env,event);
}
static napi_value front(napi_env env,napi_callback_info info) {
    return json(env,source(@"hotkey"));
}
static napi_value selected(napi_env env,napi_callback_info info) {
    size_t n=3; napi_value args[3]; int32_t pid; double x,y;
    napi_get_cb_info(env,info,&n,args,NULL,NULL);
    if(!enabled || n!=3 || napi_get_value_int32(env,args[0],&pid)!=napi_ok ||
       napi_get_value_double(env,args[1],&x)!=napi_ok || napi_get_value_double(env,args[2],&y)!=napi_ok ||
       NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier!=pid)return json(env,nil);
    int request=++generation;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        @autoreleasepool {
            NSString *text=readSelection(pid,CGPointMake(x,y));
            dispatch_async(dispatch_get_main_queue(),^{
                if(request==generation && enabled && !pending &&
                   NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier==pid)
                    pending=@{@"kind":@"result",@"text":text ?: @""};
            });
        }
    });
    return json(env,nil);
}
// A private pasteboard exercises the native Services entry point without touching
// the user's clipboard or querying any other process.
static napi_value testService(napi_env env,napi_callback_info info) {
    size_t n=1; napi_value args[1]; char bytes[20001]; size_t size;
    napi_get_cb_info(env,info,&n,args,NULL,NULL);
    if(n!=1 || napi_get_value_string_utf8(env,args[0],bytes,sizeof(bytes),&size)!=napi_ok)return json(env,nil);
    NSPasteboard *board=[NSPasteboard pasteboardWithUniqueName];
    [board setString:[NSString stringWithUTF8String:bytes] forType:NSPasteboardTypeString];
    [provider lingoraSelection:board userData:nil error:NULL];
    [board releaseGlobally];
    return poll(env,info);
}
static napi_value init(napi_env env,napi_value exports) {
    napi_property_descriptor properties[]={
        {"configure",0,configure}, {"poll",0,poll}, {"front",0,front}, {"selected",0,selected},
        {"testService",0,testService}
    };
    napi_define_properties(env,exports,sizeof(properties)/sizeof(properties[0]),properties);
    return exports;
}
NAPI_MODULE(lingora_selection, init)
