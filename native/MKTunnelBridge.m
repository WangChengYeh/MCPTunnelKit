#import "MKTunnelBridge.h"
#import <MCPTunnelKit/MCPTunnelKit.h>

// Go calls this off-main. A timed-out dispatched operation can have an
// unknown outcome; invalidate the callback to prevent further dispatches.
@interface MKCallback : NSObject <MobileLocalHandler>
@property(atomic) BOOL enabled;
@property(nonatomic, copy) MKLocalDispatcher dispatchRequest;
@end
@implementation MKCallback
- (NSString *)handle:(NSString *)requestJSON error:(NSError **)error {
    if (NSThread.isMainThread || !self.enabled) {
        if (error) *error = [NSError errorWithDomain:@"MCPTunnelKit" code:1 userInfo:nil];
        return @"";
    }
    NSData *data = [requestJSON dataUsingEncoding:NSUTF8StringEncoding];
    id request = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
    if (![request isKindOfClass:NSDictionary.class]) {
        if (error) *error = [NSError errorWithDomain:@"MCPTunnelKit" code:2 userInfo:nil];
        return @"";
    }
    dispatch_semaphore_t signal = dispatch_semaphore_create(0);
    __block NSString *answer = nil;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (!self.enabled) { dispatch_semaphore_signal(signal); return; }
        self.dispatchRequest(request, ^(NSDictionary *response) {
            if (self.enabled && [response isKindOfClass:NSDictionary.class] && [NSJSONSerialization isValidJSONObject:response]) {
                NSData *encoded = [NSJSONSerialization dataWithJSONObject:response options:0 error:NULL];
                answer = encoded ? [[NSString alloc] initWithData:encoded encoding:NSUTF8StringEncoding] : nil;
            }
            dispatch_semaphore_signal(signal);
        });
    });
    if (dispatch_semaphore_wait(signal, dispatch_time(DISPATCH_TIME_NOW, 10 * NSEC_PER_SEC)) != 0) {
        self.enabled = NO;
        if (error) *error = [NSError errorWithDomain:@"MCPTunnelKit" code:3 userInfo:nil];
        return @"";
    }
    if (!answer) {
        if (error) *error = [NSError errorWithDomain:@"MCPTunnelKit" code:4 userInfo:nil];
        return @"";
    }
    return answer;
}
@end

@interface MKTunnelBridge ()
@property(nonatomic, strong) MobileClient *client;
@property(nonatomic, copy) MKProfileResolver resolver;
@property(nonatomic, copy) MKTrustCheck trustCheck;
@property(nonatomic, copy, nullable) MKLocalDispatcher dispatcher;
@property(nonatomic, strong, nullable) MKCallback *activeCallback;
@end

static NSString *MKString(id value) {
    return [value isKindOfClass:NSString.class] ? value : @"";
}

@implementation MKTunnelBridge
- (instancetype)initWithProfileResolver:(MKProfileResolver)resolver
                             trustCheck:(MKTrustCheck)trustCheck {
    return [self initWithProfileResolver:resolver trustCheck:trustCheck localDispatcher:nil];
}
- (instancetype)initWithProfileResolver:(MKProfileResolver)resolver
                             trustCheck:(MKTrustCheck)trustCheck
                        localDispatcher:(MKLocalDispatcher)dispatcher {
    self = [super init];
    if (self) {
        _resolver = [resolver copy];
        _trustCheck = [trustCheck copy];
        _dispatcher = [dispatcher copy];
        _client = MobileNewClient();
    }
    return self;
}

- (void)stop {
    self.activeCallback.enabled = NO;
    [self.client stop];
}

- (NSDictionary *)status {
    NSData *data = [[self.client statusJSON] dataUsingEncoding:NSUTF8StringEncoding];
    id value = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
    return [value isKindOfClass:NSDictionary.class] ? value : @{@"phase": @"unavailable"};
}

- (void)userContentController:(WKUserContentController *)controller
     didReceiveScriptMessage:(WKScriptMessage *)message
                replyHandler:(void (^)(id _Nullable, NSString * _Nullable))replyHandler {
    (void)controller;
    if (!message.frameInfo.isMainFrame || !self.trustCheck || !self.trustCheck(message)) {
        replyHandler(nil, @"mcp_tunnel_origin_not_authorized"); return;
    }
    if (![message.body isKindOfClass:NSDictionary.class]) {
        replyHandler(nil, @"mcp_tunnel_bad_request"); return;
    }
    NSDictionary *body = message.body;
    NSString *action = MKString(body[@"action"]);
    if ([action isEqualToString:@"status"] && body.count == 1) {
        replyHandler([self status], nil); return;
    }
    if ([action isEqualToString:@"stop"] && body.count == 1) {
        [self stop]; replyHandler([self status], nil); return;
    }
    if (![action isEqualToString:@"start"] || body.count != 2 || !body[@"credentialProfile"]) {
        replyHandler(nil, @"mcp_tunnel_bad_request"); return;
    }
    NSString *profile = MKString(body[@"credentialProfile"]);
    if (profile.length == 0 || profile.length > 256 || !self.resolver) {
        replyHandler(nil, @"mcp_tunnel_profile_not_authorized"); return;
    }
    NSDictionary *config = self.resolver(profile);
    if (![config isKindOfClass:NSDictionary.class] || ![config[@"allowedTools"] isKindOfClass:NSArray.class] ||
        ![NSJSONSerialization isValidJSONObject:config[@"allowedTools"]]) {
        replyHandler(nil, @"mcp_tunnel_profile_not_authorized"); return;
    }
    NSData *tools = [NSJSONSerialization dataWithJSONObject:config[@"allowedTools"] options:0 error:NULL];
    NSString *allowlist = tools ? [[NSString alloc] initWithData:tools encoding:NSUTF8StringEncoding] : nil;
    NSError *error = nil;
    BOOL ok = NO;
    if (allowlist && self.dispatcher) {
        MKCallback *callback = [MKCallback new];
        callback.enabled = YES;
        callback.dispatchRequest = self.dispatcher;
        ok = [self.client startWithHandler:MKString(config[@"tunnelID"])
                                runtimeKey:MKString(config[@"runtimeKey"])
                            organizationID:MKString(config[@"organizationID"])
                          allowedToolsJSON:allowlist handler:callback error:&error];
        if (ok) self.activeCallback = callback;
        else callback.enabled = NO;
    } else if (allowlist) {
        ok = [self.client start:MKString(config[@"tunnelID"])
                                  runtimeKey:MKString(config[@"runtimeKey"])
                              organizationID:MKString(config[@"organizationID"])
                                    localURL:MKString(config[@"localURL"])
                                  localToken:MKString(config[@"localToken"])
                            allowedToolsJSON:allowlist
                                       error:&error];
    }
    // Never expose raw native/SDK error data or a credential dictionary.
    if (!ok) {replyHandler(nil, @"mcp_tunnel_start_rejected"); return;}
    replyHandler([self status], nil);
}
@end
