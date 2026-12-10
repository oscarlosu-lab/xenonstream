export interface GyroWebHidDevice {
    vendorId: number
    productId: number
    productName?: string
    opened: boolean
    open(): Promise<void>
    close(): Promise<void>
    sendReport(reportId: number, data: BufferSource): Promise<void>
    receiveFeatureReport(reportId: number): Promise<DataView>
    addEventListener(type: string, listener: (event: any) => void): void
    removeEventListener(type: string, listener: (event: any) => void): void
}

export interface GyroWebHidInputReportEvent {
    device: GyroWebHidDevice
    reportId: number
    data: DataView
}

export interface GyroWebHidApi {
    getDevices(): Promise<GyroWebHidDevice[]>
    requestDevice(options: { filters: ReadonlyArray<{ vendorId: number; productId?: number }> }): Promise<GyroWebHidDevice[]>
    addEventListener(type: string, listener: (event: any) => void): void
    removeEventListener(type: string, listener: (event: any) => void): void
}
